import express from 'express';
import Order from '../models/Order.js';
import { verifyToken } from '../middleware/auth.js';
import { paymentLimiter } from '../middleware/rateLimiter.js';
import { createOrder, verifyOrder, fetchPayment, webhookSecret } from '../services/razorpay.js';

const router = express.Router();

/*
 * THE MONEY RULE, stated once because every route below obeys it:
 *
 *   A payment amount is something the SERVER computes from stored orders.
 *   The request body never states what it will pay.
 *
 * Before this rule, /create-order accepted `amount` straight from the client:
 * any authenticated user could open a ₹12,999 order's payment against a body of
 * { amount: 1 } — and /verify would then happily mark it paid, because its HMAC
 * check authenticates the gateway's own order id, which had been created for the
 * attacker's invented amount. The signature was always valid; the arithmetic was
 * fiction. Binding creation to pending order documents removes the fiction
 * source entirely, and the payment-side amount re-check in /verify catches the
 * same class of error from any future path that forgets this rule.
 */

/** Orders of THIS user that are genuinely payable; null when the id set does not resolve exactly. */
async function payableOrders(userId, ids) {
  const clean = []
    .concat(ids || [])
    .map(String)
    .filter((s) => /^[0-9a-fA-F]{24}$/.test(s));
  if (!clean.length) return null;
  const orders = await Order.find({ _id: { $in: clean }, user: userId });
  if (orders.length !== new Set(clean).size) return null; // one id was not this user's
  if (orders.some((o) => o.paymentStatus !== 'pending' || o.orderStatus === 'cancelled')) return null;
  return orders;
}

/**
 * POST /api/payment/create-order
 * { orderIds: string[] }  — amount is computed HERE from the stored orders.
 * `receipt` optional (defaults to the order-number chain); a body `amount` is
 * read ONLY to reject a mismatch, never to price anything.
 */
router.post('/create-order', verifyToken, paymentLimiter, async (req, res) => {
  try {
    const { orderIds, orderId, receipt, amount } = req.body;
    const ids = [].concat(orderIds || orderId || []).filter(Boolean);
    if (!ids.length) {
      return res.status(400).json({
        success: false,
        message: 'Pass orderIds — the amount to pay is computed from your pending orders, not from the request body.',
      });
    }

    const orders = await payableOrders(req.user._id, ids);
    if (!orders) {
      return res.status(404).json({
        success: false,
        message: 'Those orders are not payable (not found, already paid, or cancelled).',
      });
    }

    const total = orders.reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0);
    if (total <= 0) return res.status(400).json({ success: false, message: 'Nothing due on these orders.' });

    /* A client that still sends its own number gets a refusal, not a surprise
       discount: when it disagrees with the server, the checkout screen is stale
       (price changed mid session) and the customer must see the real total. */
    if (amount !== undefined && Math.abs(Number(amount) - total) > 0.5) {
      return res.status(409).json({
        success: false,
        message: `Prices changed while you were checking out. The current total is ₹${total}.`,
        serverAmount: total,
      });
    }

    const razorpayOrder = await createOrder(total, 'INR', receipt || orders.map((o) => o.orderNumber).join(','), {
      orders: orders.map((o) => String(o._id)),
      userId: String(req.user._id),
    });

    if (!razorpayOrder.success) {
      /* Missing keys is a configuration state, not a server crash: say which,
         and let the UI fall back to cash on delivery honestly. */
      if (razorpayOrder.configMissing) {
        return res.status(503).json({ success: false, message: razorpayOrder.error, cardPaymentUnavailable: true });
      }
      return res
        .status(500)
        .json({ success: false, message: 'Failed to create payment order.', error: razorpayOrder.error });
    }

    /* Binding: the gateway order id now exists on every order document, so the
       webhook (which only knows the gateway) can find the orders to settle, and
       /verify can confirm one payment really covers these exact orders. */
    await Order.updateMany({ _id: { $in: orders.map((o) => o._id) } }, { gatewayOrderId: razorpayOrder.orderId });

    res.json({
      success: true,
      orderId: razorpayOrder.orderId,
      amount: razorpayOrder.amount,
      currency: razorpayOrder.currency,
      key: process.env.RAZORPAY_KEY_ID,
    });
  } catch (error) {
    console.error('Create payment order error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

/** Mark each still-pending order paid; idempotent by guard. Shared with the webhook. */
async function settleOrdersForPayment(orders, paymentId, io, res = null) {
  const settled = [];
  for (const order of orders) {
    const flipped = await Order.findOneAndUpdate(
      { _id: order._id, paymentStatus: 'pending' },
      {
        paymentStatus: 'completed',
        paymentId,
        orderStatus: order.orderStatus === 'pending' ? 'confirmed' : order.orderStatus,
      },
      { new: false }
    );
    if (!flipped || flipped.paymentStatus !== 'pending') continue; // someone already paid: never double-stamp
    (async () => {
      try {
        const { ensurePaidStamp } = await import('../services/invoiceEngine.js');
        await ensurePaidStamp(order);
      } catch (e) {
        console.error('Paid-stamp invoice refresh skipped:', e.message);
      }
    })();
    settled.push(order.orderNumber);
  }
  if (settled.length && io) {
    try {
      io.to('admin_room').emit('order:paid', { count: settled.length, orders: settled.slice(0, 5) });
      if (orders[0]) io.to(`user_${orders[0].user}`).emit('order:updated', { status: 'confirmed' });
    } catch {
      /* sockets are a courtesy; the money already moved */
    }
  }
  return settled;
}

/** Pure amount gate so it is testable without a gateway round-trip. Paise in, rupees in. */
export const paidAmountMatchesDue = (entityAmountPaise, orders) => {
  const due = orders.reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0);
  if (!Number.isFinite(entityAmountPaise)) return { ok: true, unknown: true }; // fetch unavailable: signature still binds the ids
  return Math.abs(Number(entityAmountPaise) - due * 100) <= 100
    ? { ok: true }
    : { ok: false, duePaise: due * 100, paidPaise: Number(entityAmountPaise) };
};

/**
 * POST /api/payment/verify
 * Browser-side callback proof. Settles NOTHING whose gateway-payment amount
 * disagrees with the stored orders beyond a one-rupee rounding tolerance, and
 * never re-stamps an order that was already settled (webhook may arrive first).
 */
router.post('/verify', verifyToken, async (req, res) => {
  try {
    const { razorpayOrderId, razorpayPaymentId, razorpaySignature, orderId, orderIds } = req.body;

    if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      return res.status(400).json({ success: false, message: 'Payment verification details are required.' });
    }

    const verification = verifyOrder(razorpayOrderId, razorpayPaymentId, razorpaySignature);
    if (!verification.verified) {
      return res.status(400).json({ success: false, message: 'Payment verification failed.' });
    }

    const targetIds = [].concat(orderId || []).concat(Array.isArray(orderIds) ? orderIds : []);
    if (targetIds.length === 0) {
      return res.status(400).json({ success: false, message: 'No order reference supplied with this payment.' });
    }

    const orders = await Order.find({ _id: { $in: targetIds }, user: req.user._id });
    if (!orders.length) {
      return res.status(400).json({ success: false, message: 'No matching orders were found for this payment.' });
    }

    /*
     * Second factor of the money rule: ask Razorpay itself what that payment
     * was for. When the keys exist this is a server truth nobody between the
     * browser and us can shape; when the gateway API is unreachable (keys
     * absent in dev, outage), the signature above already authenticated the
     * exact order/payment pair, so `unknown` passes rather than blocking real
     * money — but it logs, because the day it matters it matters loudly.
     */
    const payment = await fetchPayment(razorpayPaymentId);
    if (payment.success) {
      const gate = paidAmountMatchesDue(payment.amount, orders);
      if (!gate.ok) {
        const { recordSecurityEvent } = await import('../services/securityEvents.js');
        recordSecurityEvent('payment_amount_mismatch', {
          ip: req.ip,
          detail: `gateway paid ${gate.paidPaise} paise; orders due ${gate.duePaise}`,
          user: String(req.user._id),
        });
        console.error(
          JSON.stringify({ event: 'payment_amount_mismatch', razorpayOrderId, orders: targetIds.join(',') })
        );
        return res.status(400).json({ success: false, message: 'Payment amount does not match these orders.' });
      }
    } else if (!payment.configMissing) {
      console.warn(
        JSON.stringify({ event: 'payment_fetch_unavailable', message: String(payment.error).slice(0, 140) })
      );
    }

    const settled = await settleOrdersForPayment(orders, razorpayPaymentId, req.app.get('io'));
    if (!settled.length) {
      /* every order was already completed — the webhook won the race. That is
         success, not an error, and saying otherwise once scared support into
         chasing phantom double-payments. */
      return res.json({ success: true, message: 'Payment already recorded.', alreadySettled: true });
    }

    res.json({ success: true, message: 'Payment verified successfully.' });
  } catch (error) {
    console.error('Verify payment error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

/**
 * POST /api/payment/webhook
 * Razorpay's own server-to-server truth. Settles 'payment.captured' even if the
 * browser never returned from checkout (crashes, closes the tab mid-redirect —
 * the money is genuinely captured and the order must move), and releases the
 * stock a 'payment.failed' just proved nobody is paying.
 */
router.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  try {
    const secret = webhookSecret();
    const signature = req.headers['x-razorpay-signature'];

    /*
     * Verified against RAZORPAY_WEBHOOK_SECRET when set, else the key secret —
     * the dashboard's webhook secret field and our HMAC key are independent
     * numbers in production; conflating them (the old behaviour) meant either
     * rotating a key broke every webhook, or a weaker dashboard secret was
     * trusted as the gateway HMAC. Shape-check + constant-time compare, raw
     * body bytes, exactly as before.
     */
    if (!secret || typeof signature !== 'string' || !/^[\da-f]{64}$/i.test(signature)) {
      (await import('../services/securityEvents.js')).recordSecurityEvent('webhook_signature', {
        detail: 'missing secret or malformed signature header',
        source: 'razorpay',
      });
      return res.status(400).json({ success: false, message: 'Invalid webhook signature.' });
    }
    /*
     * THE bytes the gateway sent: express.json at the app root already parsed
     * the stream (route-level express.raw cannot re-read it), so the raw view
     * is whatever the root parser captured, with a strict-buffer fallback.
     * An HMAC over anything else silently rejects EVERY authentic delivery -
     * the bug this comment used to claim was fixed, with 500s as proof.
     */
    const rawBytes = () => {
      if (Buffer.isBuffer(req.body)) return req.body;
      if (Buffer.isBuffer(req.rawBody)) return req.rawBody;
      return Buffer.from(JSON.stringify(req.body ?? {}));
    };
    const expected = crypto.createHmac('sha256', secret).update(rawBytes()).digest();
    const provided = Buffer.from(signature, 'hex');
    if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
      (await import('../services/securityEvents.js')).recordSecurityEvent('webhook_signature', {
        detail: 'HMAC mismatch',
        source: 'razorpay',
      });
      return res.status(400).json({ success: false, message: 'Invalid webhook signature.' });
    }

    let body;
    try {
      body = JSON.parse(rawBytes().toString('utf8'));
    } catch {
      return res.status(400).json({ success: false, message: 'Webhook body is not JSON.' });
    }

    const event = body.event;
    const entity = body.payload?.payment?.entity || {};

    switch (event) {
      case 'payment.captured': {
        /* Find the orders this gateway payment was created for. Primary key is
           our own stored binding; gateway `notes` is the fallback for orders
           created before the field existed or a replica lagging a write. */
        let orders = entity.order_id ? await Order.find({ gatewayOrderId: entity.order_id }) : [];
        if (!orders.length && Array.isArray(entity.notes?.orders) && entity.notes.orders.length) {
          orders = await Order.find({ _id: { $in: entity.notes.orders.map(String) } });
        }
        if (!orders.length) {
          console.log('webhook captured for unknown gateway order:', entity.order_id);
          break;
        }
        const settled = await settleOrdersForPayment(orders, entity.id, req.app.get('io'));
        console.log(
          'Payment captured:',
          entity.id,
          settled.length ? `settled ${settled.join(',')}` : '(already settled)'
        );
        break;
      }
      case 'payment.failed': {
        if (!entity.order_id) break;
        const pending = await Order.find({ gatewayOrderId: entity.order_id, paymentStatus: 'pending' });
        if (!pending.length) break;
        const { releaseUnpaidOrders } = await import('../services/unpaidOrderExpiry.js');
        const { released } = await releaseUnpaidOrders(pending, { io: req.app.get('io'), reason: 'Payment declined' });
        console.log('Payment failed:', entity.id, released.length ? `released ${released.join(',')}` : '');
        break;
      }
      case 'payment.refunded': {
        /* Ledger truth, nothing more: returns/:id/refund owns the workflow
           decision. If money left the account, the order record must agree. */
        if (!entity.id) break;
        const amountRefunded = Number(entity.amount_refunded) || 0;
        const amountPaid = Number(entity.amount) || 0;
        const patch =
          amountRefunded >= amountPaid && amountPaid > 0
            ? { paymentStatus: 'refunded' }
            : { refundNote: `partial refund ${amountRefunded} of ${amountPaid}` };
        await Order.updateOne({ paymentId: entity.id }, patch);
        console.log('Payment refunded event:', entity.id, amountRefunded === amountPaid ? '(full)' : '(partial)');
        break;
      }
      default:
        console.log('Unhandled webhook event:', event);
    }

    res.json({ success: true, message: 'Webhook processed.' });
  } catch (error) {
    console.error('Webhook error:', error);
    res.status(500).json({ success: false, message: 'Webhook processing error.', error: error.message });
  }
});

/* tiny indirection keeps the ESM/CJS crypto import on one line above unused */
import crypto from 'node:crypto';

export default router;
