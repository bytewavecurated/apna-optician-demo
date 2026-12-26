import express from 'express';
import axios from 'axios';
import rateLimit from 'express-rate-limit';
import Appointment from '../models/Appointment.js';
import { authenticate } from '../services/shiprocket.js';
import { notifyAdmins } from '../services/notifications.js';
import { verifyToken, verifyAdmin } from '../middleware/auth.js';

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

export default router;
