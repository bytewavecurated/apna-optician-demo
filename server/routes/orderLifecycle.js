import express from 'express';
import { verifyToken, verifySeller, verifyDeliveryPartner, verifyAdmin } from '../middleware/auth.js';
import Order from '../models/Order.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import { canMarkReady, canAssignPartner, quoteDeadline, quoteMessage } from '../services/orderLifecycle.js';
import { rankPartners } from '../services/partnerProximity.js';
import { notifyPartner } from '../services/notifications.js';
import { notify } from '../services/email.js';

const router = express.Router();

/**
 * @route   POST /api/order-lifecycle/:id/ready
 * @desc    The shop has packed it and is asking for a rider. This is the handoff:
 *          before it the order is theirs to prepare, after it it is ours to move.
 * @access  Seller
 */
router.post('/:id/ready', verifyToken, verifySeller, async (req, res) => {
  try {
    const order = await Order.findOne({ _id: req.params.id, seller: req.seller._id });
    if (!order) return res.status(404).json({ success: false, message: 'Order not found for this shop.' });

    const verdict = canMarkReady(order);
    if (!verdict.ok) return res.status(400).json({ success: false, message: verdict.message, reason: verdict.reason });

    order.orderStatus = 'ready_for_pickup';
    order.readyForPickupAt = new Date();
    await order.save();

    /* Tell the desk: an order waiting for a rider with nobody looking at it is
       the exact failure this handoff exists to prevent. */
    await notify(
      process.env.ADMIN_ALERT_EMAIL || process.env.SUPPORT_EMAIL || '',
      'Order ready for pickup',
      `Order ${order.orderNumber} is packed and waiting for a rider.`
    ).catch(() => {});

    res.json({ success: true, status: order.orderStatus });
  } catch (error) {
    console.error('Mark ready error:', error.message);
    res.status(500).json({ success: false, message: 'Could not mark the order ready.' });
  }
});

/**
 * @route   GET /api/order-lifecycle/:id/partners
 * @desc    The riders eligible for this pickup - within 2 km of the shop, drop
 *          within 10 km - nearest first, so the desk assigns rather than guesses.
 * @access  Admin
 */
router.get('/:id/partners', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const order = await Order.findById(req.params.id).lean();
    if (!order) return res.status(404).json({ success: false, message: 'Order not found.' });

    const pickup = order.pickupAddress?.coordinates
      ? { lat: order.pickupAddress.coordinates[1], lng: order.pickupAddress.coordinates[0] }
      : null;
    const drop = order.shippingAddress?.coordinates
      ? { lat: order.shippingAddress.coordinates[1], lng: order.shippingAddress.coordinates[0] }
      : null;

    if (!pickup) return res.status(400).json({ success: false, message: 'This order has no pickup coordinates.' });

    const partners = await DeliveryPartner.find({ isActive: true }).select('name email phone location isOnline').lean();
    const ranked = rankPartners({ partners, pickup, drop });

    res.json({
      success: true,
      partners: ranked.map((r) => ({
        id: r.partner._id,
        name: r.partner.name,
        toPickupKm: r.toPickupKm,
        toDropKm: r.toDropKm,
        isOnline: Boolean(r.partner.isOnline),
      })),
    });
  } catch (error) {
    console.error('Eligible partners error:', error.message);
    res.status(500).json({ success: false, message: 'Could not find riders for this pickup.' });
  }
});

/**
 * @route   POST /api/order-lifecycle/:id/assign-partner
 * @desc    Name the rider. The order moves to partner_assigned and the rider is
 *          told on every channel they have.
 * @access  Admin
 */
router.post('/:id/assign-partner', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found.' });

    const verdict = canAssignPartner(order);
    if (!verdict.ok) return res.status(400).json({ success: false, message: verdict.message, reason: verdict.reason });

    const partner = await DeliveryPartner.findById(req.body?.partnerId);
    if (!partner || !partner.isActive) {
      return res.status(400).json({ success: false, message: 'Pick an active rider.' });
    }

    order.deliveryPartner = partner._id;
    order.orderStatus = 'partner_assigned';
    order.partnerAssignedAt = new Date();
    await order.save();

    const message = `Pickup for order ${order.orderNumber} is ready at the shop.`;
    await notifyPartner({
      partnerId: partner._id,
      title: 'Pickup assigned',
      message,
      data: { orderId: String(order._id) },
    }).catch(() => {});
    await notify(partner.email, 'Pickup assigned', message).catch(() => {});

    res.json({ success: true, status: order.orderStatus, partner: { id: partner._id, name: partner.name } });
  } catch (error) {
    console.error('Assign partner error:', error.message);
    res.status(500).json({ success: false, message: 'Could not assign the rider.' });
  }
});

/**
 * @route   POST /api/order-lifecycle/:id/quote
 * @desc    Publish the price for an order that was placed without one. Until this
 *          runs the customer sees the five-minute promise, not a number.
 * @access  Admin
 */
router.post('/:id/quote', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found.' });
    if (order.pricingStatus !== 'pending_quote') {
      return res.status(400).json({ success: false, message: 'This order already has a price.' });
    }

    const amount = Number(req.body?.totalAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ success: false, message: 'A quote must be a positive amount.' });
    }

    order.totalAmount = Math.round(amount * 100) / 100;
    order.pricingStatus = 'quoted';
    order.quotedAt = new Date();
    order.orderStatus = 'confirmed';
    await order.save();

    res.json({ success: true, totalAmount: order.totalAmount, status: order.orderStatus });
  } catch (error) {
    console.error('Quote error:', error.message);
    res.status(500).json({ success: false, message: 'Could not publish the quote.' });
  }
});

/** What the customer is told while a price is being found. */
router.get('/quote-message', (req, res) => res.json({ success: true, message: quoteMessage() }));

/** Start the clock on an order that arrives without a price. */
export const startQuoteWindow = async (order) => {
  order.pricingStatus = 'pending_quote';
  order.quoteExpiresAt = quoteDeadline();
  await order.save();
  return order.quoteExpiresAt;
};

export default router;
