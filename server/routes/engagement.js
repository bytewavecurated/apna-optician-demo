import { isPayLaterOn, settleChoice, capturedPayment } from '../services/payLater.js';
import Order from '../models/Order.js';
import { createOrder as createGatewayOrder, verifyOrder } from '../services/razorpay.js';
import { lensOptionsFor } from '../services/lensOffers.js';
import express from 'express';
import axios from 'axios';
import rateLimit from 'express-rate-limit';
import Appointment from '../models/Appointment.js';
import Task from '../models/Task.js';
import User from '../models/User.js';
import StaffRole from '../models/StaffRole.js';
import Executive from '../models/Executive.js';
import { WhatsAppSettings, WhatsAppLog } from '../models/WhatsApp.js';
import { sendWhatsApp, isWhatsAppConfigured } from '../services/whatsapp.js';
import { authenticate } from '../services/shiprocket.js';
import { notifyAdmins } from '../services/notifications.js';
import { verifyToken, verifyAdmin, verifyAnyPrincipal } from '../middleware/auth.js';

const router = express.Router();
const limit = (max) => rateLimit({ windowMs: 60 * 60 * 1000, limit: max, standardHeaders: true, legacyHeaders: false });
const PIN = /^[1-9]\d{5}$/;

router.get('/delivery-check/:pin', limit(60), async (req, res) => {
  const { pin } = req.params;
  if (!PIN.test(pin)) return res.status(400).json({ success: false, message: 'Enter a valid 6-digit pincode.' });
  const unknown = {
    success: true,
    status: 'unverified',
    message: 'We will confirm delivery to this pincode at checkout.',
  };
  const pickup = process.env.SHIPROCKET_PICKUP_PINCODE;
  try {
    const auth = pickup ? await authenticate() : null;
    if (!auth?.success) return res.json(unknown);
    const { data } = await axios.get('https://apiv2.shiprocket.in/v1/external/courier/serviceability/', {
      params: { pickup_postcode: pickup, delivery_postcode: pin, weight: 0.5, cod: 0 },
      headers: { Authorization: `Bearer ${auth.token}` },
      timeout: 6000,
    });
    const couriers = data?.data?.available_courier_companies || [];
    if (!couriers.length)
      return res.json({ success: true, status: 'no', message: 'We cannot deliver to this pincode yet.' });
    const days = Math.min(...couriers.map((c) => Number(c.estimated_delivery_days) || 99));
    res.json({
      success: true,
      status: 'yes',
      message: days < 99 ? `Delivery in about ${days} days.` : 'We deliver here.',
    });
  } catch {
    res.json(unknown);
  }
});

router.post('/appointments', limit(5), async (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  const phone = String(b.phone || '').trim();
  const pincode = String(b.pincode || '').trim();
  const date = new Date(String(b.date || ''));
  const inRange = date > Date.now() && date < Date.now() + 60 * 864e5;
  if (
    !name ||
    name.length > 80 ||
    !/^[6-9]\d{9}$/.test(phone) ||
    !PIN.test(pincode) ||
    !inRange ||
    !['eye-test', 'store-visit'].includes(b.type)
  )
    return res
      .status(400)
      .json({ success: false, message: 'Check your name, mobile number, pincode and date (within 60 days).' });
  try {
    await Appointment.create({ name, phone, pincode, date, type: b.type });
    await notifyAdmins({
      title: 'New appointment request',
      message: `${b.type} on ${b.date}, pincode ${pincode}`,
    }).catch(() => {});
    res.status(201).json({ success: true, message: 'Request received. We will call you to confirm.' });
  } catch {
    res.status(500).json({ success: false, message: 'Could not save your request. Please try again.' });
  }
});

router.get('/admin/appointments', verifyToken, verifyAdmin, async (req, res) => {
  const appointments = await Appointment.find().sort({ date: 1 }).limit(200).lean();
  res.json({ success: true, appointments });
});

const text = (v) => String(v ?? '').trim();
const safe = (handler) => (req, res) =>
  handler(req, res).catch(() => res.status(400).json({ success: false, message: 'That request could not be saved.' }));

router.patch(
  '/admin/appointments/:id',
  verifyToken,
  verifyAdmin,
  safe(async (req, res) => {
    await Appointment.findByIdAndUpdate(req.params.id, { status: text(req.body.status) }, { runValidators: true });
    res.json({ success: true });
  })
);

router.get(
  '/admin/tasks',
  verifyToken,
  verifyAdmin,
  safe(async (req, res) => {
    const [tasks, staff, executives] = await Promise.all([
      Task.find().sort({ createdAt: -1 }).limit(200).lean(),
      StaffRole.find({ isActive: true }).select('name email').lean(),
      Executive.find().select('name email').lean(),
    ]);
    res.json({ success: true, tasks, people: [...staff, ...executives].map(({ name, email }) => ({ name, email })) });
  })
);

router.post(
  '/admin/tasks',
  verifyToken,
  verifyAdmin,
  safe(async (req, res) => {
    const { title, details, assignee, due } = req.body;
    await Task.create({ title: text(title), details: text(details), assignee: text(assignee), due: due || undefined });
    res.status(201).json({ success: true });
  })
);

const emailOf = async (principal) =>
  (await User.findById(principal.id).select('email'))?.email ||
  (await Executive.findById(principal.id).select('email'))?.email;

router.get(
  '/my-tasks',
  verifyAnyPrincipal,
  safe(async (req, res) => {
    const assignee = await emailOf(req.principal);
    const tasks = assignee ? await Task.find({ assignee: assignee.toLowerCase() }).sort({ createdAt: -1 }).lean() : [];
    res.json({ success: true, tasks });
  })
);

router.patch(
  '/my-tasks/:id',
  verifyAnyPrincipal,
  safe(async (req, res) => {
    const assignee = (await emailOf(req.principal))?.toLowerCase();
    const task =
      assignee &&
      (await Task.findOneAndUpdate(
        { _id: req.params.id, assignee },
        { status: text(req.body.status) },
        { runValidators: true }
      ));
    res.status(task ? 200 : 404).json({ success: Boolean(task) });
  })
);

router.get(
  '/admin/whatsapp',
  verifyToken,
  verifyAdmin,
  safe(async (req, res) => {
    const settings = await WhatsAppSettings.findOneAndUpdate(
      { key: 'main' },
      {},
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    const log = await WhatsAppLog.find().sort({ createdAt: -1 }).limit(30).lean();
    res.json({ success: true, configured: isWhatsAppConfigured(), settings, log });
  })
);

router.put(
  '/admin/whatsapp',
  verifyToken,
  verifyAdmin,
  safe(async (req, res) => {
    const { enabled, statuses, templates } = req.body;
    await WhatsAppSettings.findOneAndUpdate(
      { key: 'main' },
      { enabled: enabled === true, statuses: [].concat(statuses || []).map(text), templates: templates || {} },
      { upsert: true, runValidators: true }
    );
    res.json({ success: true });
  })
);

router.post(
  '/admin/whatsapp/test',
  verifyToken,
  verifyAdmin,
  limit(10),
  safe(async (req, res) => {
    const result = await sendWhatsApp(text(req.body.phone), { body: 'Apna Optician test message.' });
    res.json({ success: result.ok, message: result.ok ? 'Test message sent.' : result.error });
  })
);

router.get('/whatsapp-consent', verifyToken, (req, res) =>
  res.json({ success: true, optIn: Boolean(req.user.whatsappOptIn) })
);

router.put(
  '/whatsapp-consent',
  verifyToken,
  safe(async (req, res) => {
    await User.updateOne({ _id: req.user._id }, { whatsappOptIn: req.body.optIn === true });
    res.json({ success: true });
  })
);

router.get(
  '/lens-options/:productId',
  safe(async (req, res) => {
    /* Shown only while these prices are the ones actually charged. */
    res.json({ success: true, options: isPayLaterOn() ? await lensOptionsFor(req.params.productId) : [] });
  })
);

router.get('/reorder-consent', verifyToken, (req, res) =>
  res.json({ success: true, optIn: Boolean(req.user.reorderReminders) })
);

router.put(
  '/reorder-consent',
  verifyToken,
  safe(async (req, res) => {
    await User.updateOne({ _id: req.user._id }, { reorderReminders: req.body.optIn === true });
    res.json({ success: true });
  })
);

const waiting = (req) => ({
  user: req.user._id,
  'payChoice.status': 'awaiting_customer',
  orderStatus: { $ne: 'cancelled' },
});

router.get(
  '/pay-choices',
  verifyToken,
  safe(async (req, res) => {
    const orders = await Order.find(waiting(req)).select('orderNumber totalAmount codFee payChoice.deadline').lean();
    res.json({ success: true, orders });
  })
);

router.post(
  '/pay-choices/:id',
  verifyToken,
  safe(async (req, res) => {
    const order = await Order.findOne({ ...waiting(req), _id: req.params.id });
    if (!order || order.payChoice.deadline < new Date()) {
      return res
        .status(409)
        .json({ success: false, message: 'The time to choose has passed. This order is cash on delivery.' });
    }
    /* Never start a second charge, or choose cash, over a payment already made. */
    const earlier = order.payChoice.gatewayOrderId ? await capturedPayment(order.payChoice.gatewayOrderId) : '';
    if (earlier) {
      order.paymentId = earlier;
      await settleChoice(order, 'online');
      return res.json({ success: true, paid: true });
    }
    if (req.body.choice === 'cod') {
      await settleChoice(order, 'cod');
      return res.json({ success: true });
    }
    const gateway = await createGatewayOrder(order.totalAmount - (order.codFee || 0), 'INR', order.orderNumber);
    if (!gateway.success)
      return res.status(503).json({ success: false, message: 'Online payment is not available right now.' });
    order.payChoice.gatewayOrderId = gateway.orderId;
    await order.save();
    res.json({
      success: true,
      gateway: { orderId: gateway.orderId, amount: gateway.amount, key: process.env.RAZORPAY_KEY_ID },
    });
  })
);

router.post(
  '/pay-choices/:id/confirm',
  verifyToken,
  safe(async (req, res) => {
    const order = await Order.findOne({ _id: req.params.id, user: req.user._id, orderStatus: { $ne: 'cancelled' } });
    const { paymentId, signature } = req.body;
    const gatewayId = order?.payChoice?.gatewayOrderId;
    if (
      !gatewayId ||
      order.paymentStatus === 'completed' ||
      !verifyOrder(gatewayId, String(paymentId), signature).verified
    ) {
      return res.status(400).json({ success: false, message: 'That payment could not be verified.' });
    }
    order.paymentId = String(paymentId);
    await settleChoice(order, 'online');
    res.json({ success: true });
  })
);

export default router;
