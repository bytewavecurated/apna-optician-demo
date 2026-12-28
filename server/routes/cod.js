import { isQrConfigured, isCod, createQr, confirmQrPayment } from '../services/codQr.js';
import express from 'express';
import { verifyToken, verifyDeliveryPartner, verifyAdmin } from '../middleware/auth.js';
import Order from '../models/Order.js';
import {
  generateDeliveryCode,
  canCompleteRide,
  partnerRemittance,
  remittanceReference,
} from '../services/codReconciliation.js';

const router = express.Router();

/**
 * @route   POST /api/cod/:orderId/remit
 * @desc    A partner records the cash they collected and what they owe. Must
 *          happen BEFORE the ride can close.
 * @access  Delivery partner
 */
router.post('/:orderId/remit', verifyDeliveryPartner, async (req, res) => {
  try {
    const order = await Order.findOne({ _id: req.params.orderId, assignedDeliveryPartner: req.partner._id });
    if (!order) return res.status(404).json({ success: false, message: 'Order not found for this partner.' });

    if (String(order.paymentMethod || '').toLowerCase() !== 'cod') {
      return res.status(400).json({ success: false, message: 'This order is not cash on delivery.' });
    }

    if (isQrConfigured()) {
      return res.status(400).json({ success: false, message: 'Collect this payment with the QR code.' });
    }

    const settlement = partnerRemittance({
      cashCollected: order.totalAmount,
      partnerEarning: order.deliveryEarning ?? 0,
    });

    order.cashCollected = settlement.cashCollected;
    order.cashRemitted = settlement.partnerOwesPlatform;
    order.cashRemittedAt = new Date();
    order.cashRemittanceRef = remittanceReference({ orderNumber: order.orderNumber, partnerId: req.partner._id });
    await order.save();

    res.json({ success: true, settlement, reference: order.cashRemittanceRef });
  } catch (error) {
    console.error('COD remit error:', error.message);
    res.status(500).json({ success: false, message: 'Could not record the remittance.' });
  }
});

/**
 * @route   POST /api/cod/:orderId/complete
 * @desc    Close a ride. Refused without the customer's code, and on a COD order
 *          refused until the cash is remitted.
 * @access  Delivery partner
 */
router.post('/:orderId/complete', verifyDeliveryPartner, async (req, res) => {
  try {
    const order = await Order.findOne({ _id: req.params.orderId, assignedDeliveryPartner: req.partner._id }).select(
      '+deliveryCode'
    );
    if (!order) return res.status(404).json({ success: false, message: 'Order not found for this partner.' });

    const verdict = canCompleteRide({
      paymentMethod: order.paymentMethod,
      givenCode: req.body?.code,
      expectedCode: order.deliveryCode,
      codeIssuedAt: order.deliveryCodeIssuedAt,
      wrongAttempts: order.deliveryCodeAttempts || 0,
      remitted: Boolean(order.cashRemittedAt),
    });

    if (!verdict.ok) {
      /* A wrong guess is counted, so five of them burn the code rather than
         leaving a four-digit door open to a loop. */
      if (verdict.reason === 'code-mismatch') {
        order.deliveryCodeAttempts = (order.deliveryCodeAttempts || 0) + 1;
        await order.save();
      }
      return res.status(400).json({ success: false, message: verdict.message, reason: verdict.reason });
    }

    order.orderStatus = 'delivered';
    order.deliveredAt = new Date();
    order.deliveryCode = undefined;
    await order.save();

    res.json({ success: true, orderNumber: order.orderNumber });
  } catch (error) {
    console.error('COD complete error:', error.message);
    res.status(500).json({ success: false, message: 'Could not close the delivery.' });
  }
});

/**
 * @route   GET /api/cod/admin/ledger
 * @desc    The COD page: what was collected, what was remitted, by whom.
 * @access  Admin
 */
router.get('/admin/ledger', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const filter = { paymentMethod: 'cod' };
    if (req.query.pending === '1') filter.cashRemittedAt = { $ne: null };

    const [rows, total] = await Promise.all([
      Order.find(filter)
        .select(
          'orderNumber totalAmount cashCollected cashRemitted cashRemittedAt cashRemittanceRef deliveryPartner createdAt'
        )
        .populate('deliveryPartner', 'name email phone')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Order.countDocuments(filter),
    ]);

    res.json({ success: true, rows, pagination: { total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) } });
  } catch {
    res.status(500).json({ success: false, message: 'Could not read the COD ledger.' });
  }
});

/** Issue the code a customer is sent the moment their order is placed. */
export const issueDeliveryCode = async (order) => {
  order.deliveryCode = generateDeliveryCode();
  order.deliveryCodeIssuedAt = new Date();
  order.deliveryCodeAttempts = 0;
  await order.save();
  return order.deliveryCode;
};

const ownRun = (req) => Order.findOne({ _id: req.params.orderId, assignedDeliveryPartner: req.partner._id });

router.post('/:orderId/qr', verifyDeliveryPartner, async (req, res) => {
  try {
    const order = await ownRun(req);
    if (!order || !isCod(order) || ['delivered', 'cancelled'].includes(order.orderStatus)) {
      return res.status(400).json({ success: false, message: 'This order has no payment to collect.' });
    }
    if (!isQrConfigured()) {
      return res.status(503).json({ success: false, message: 'QR payment is not set up yet. Contact the desk.' });
    }
    if (await confirmQrPayment(order)) return res.json({ success: true, paid: true });
    res.json({ success: true, paid: false, ...(await createQr(order)) });
  } catch (error) {
    console.error('COD QR error:', error.message);
    res.status(502).json({ success: false, message: 'Could not create the QR code. Try again.' });
  }
});

router.get('/:orderId/qr', verifyDeliveryPartner, async (req, res) => {
  try {
    const order = await ownRun(req);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found.' });
    res.json({ success: true, paid: await confirmQrPayment(order) });
  } catch (error) {
    console.error('COD QR check error:', error.message);
    res.status(502).json({ success: false, message: 'Could not check the payment.' });
  }
});

export default router;
