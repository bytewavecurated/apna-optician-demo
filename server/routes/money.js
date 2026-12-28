/* One searchable view of where every rupee is. Admin only. */
import { decidePartnerWithdrawal } from '../services/deliveryPartnerPayment.js';
import express from 'express';
import Order from '../models/Order.js';
import Seller from '../models/Seller.js';
import SellerPayout from '../models/SellerPayout.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import { sellerEarnings } from '../services/payoutRequests.js';
import { syncCourierCash, markRemitted } from '../services/courierCash.js';
import { verifyToken, verifyAdmin } from '../middleware/auth.js';

const router = express.Router();
const money = (n) => Math.round(Number(n || 0) * 100) / 100;
const orderRows = (filter) =>
  Order.find(filter).populate('seller', 'storeName shopName name').sort({ createdAt: -1 }).limit(2000).lean();
const sellerName = (s) => s?.storeName || s?.shopName || s?.name || '';

const VIEWS = {
  shipments: async () =>
    (await orderRows({ shiprocketOrderId: { $exists: true, $ne: '' } })).map((o) => ({
      id: String(o._id),
      date: o.createdAt,
      order: o.orderNumber,
      shiprocketId: o.shiprocketOrderId,
      seller: sellerName(o.seller),
      amount: money(o.totalAmount),
      payment: o.paymentMethod,
      status: o.paymentMethod !== 'cod' ? 'prepaid' : o.cashRemittedAt ? 'received' : 'awaiting',
      reference: o.cashRemittanceRef,
    })),
  commission: async () =>
    (await orderRows({ orderStatus: 'delivered' })).map((o) => ({
      id: String(o._id),
      date: o.deliveredAt || o.createdAt,
      order: o.orderNumber,
      seller: sellerName(o.seller),
      sales: money(o.subtotal),
      commission: money(o.commissionAmount),
      status: o.commissionAmount > 0 ? 'booked' : 'not booked',
    })),
  sellers: async () => {
    const sellers = await Seller.find().select('storeName shopName name email phone').limit(500).lean();
    return Promise.all(
      sellers.map(async (s) => {
        const e = await sellerEarnings(s._id);
        return {
          id: String(s._id),
          seller: sellerName(s),
          email: s.email,
          phone: s.phone,
          earned: e.net,
          requested: e.pendingPayout,
          available: e.available,
          status: e.available > 0 ? 'owed' : 'nothing due',
        };
      })
    );
  },
  partners: async () =>
    (await DeliveryPartner.find().select('name phone totalEarnings totalWithdrawn').limit(1000).lean()).map((p) => ({
      id: String(p._id),
      partner: p.name,
      phone: p.phone,
      earned: money(p.totalEarnings),
      withdrawn: money(p.totalWithdrawn),
      balance: money(p.totalEarnings - p.totalWithdrawn),
      status: p.totalEarnings - p.totalWithdrawn > 0 ? 'owed' : 'nothing due',
    })),
  'seller-payouts': async () =>
    (
      await SellerPayout.find().populate('seller', 'storeName shopName name').sort({ createdAt: -1 }).limit(2000).lean()
    ).map((p) => ({
      id: String(p._id),
      date: p.requestedAt || p.createdAt,
      payout: p.payoutNumber,
      seller: sellerName(p.seller),
      amount: money(p.netAmount),
      status: p.status,
      note: p.rejectionReason,
    })),
  'partner-payouts': async () =>
    (
      await DeliveryPartner.find({ 'withdrawals.0': { $exists: true } })
        .select('name phone withdrawals')
        .lean()
    ).flatMap((p) =>
      p.withdrawals.map((w) => ({
        id: String(w._id),
        partnerId: String(p._id),
        date: w.at,
        partner: p.name,
        phone: p.phone,
        amount: money(w.amount),
        status: w.status === 'awaiting_settlement' && w.approvedAt ? 'approved' : w.status,
      }))
    ),
};

router.get('/:view', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const load = Object.hasOwn(VIEWS, req.params.view) && VIEWS[req.params.view];
    if (!load) return res.status(404).json({ success: false, message: 'No such view.' });
    const all = await load();
    const q = String(req.query.q || '').toLowerCase();
    const status = String(req.query.status || '');
    const from = req.query.from ? new Date(String(req.query.from)) : null;
    const to = req.query.to ? new Date(`${String(req.query.to)}T23:59:59`) : null;
    const rows = all.filter(
      (r) =>
        (!q || Object.values(r).join(' ').toLowerCase().includes(q)) &&
        (!status || r.status === status) &&
        (!from || (r.date && new Date(r.date) >= from)) &&
        (!to || (r.date && new Date(r.date) <= to))
    );
    const page = Math.max(1, Number(req.query.page) || 1);
    res.json({
      success: true,
      rows: rows.slice((page - 1) * 50, page * 50),
      total: rows.length,
      statuses: [...new Set(all.map((r) => r.status))],
    });
  } catch (error) {
    console.error('Money view error:', error.message);
    res.status(500).json({ success: false, message: 'Could not load this view.' });
  }
});

router.post('/shipments/sync', verifyToken, verifyAdmin, async (req, res) => {
  const result = await syncCourierCash().catch(() => ({ ok: false, message: 'Shiprocket could not be reached.' }));
  res.json({ success: result.ok, message: result.message });
});

const reference = (req) => String(req.body?.reference || '').trim();

router.post('/shipments/:id/received', verifyToken, verifyAdmin, async (req, res) => {
  const order = await Order.findById(req.params.id).catch(() => null);
  if (!order || order.paymentMethod !== 'cod' || order.cashRemittedAt || reference(req).length < 6) {
    return res.status(400).json({ success: false, message: 'Enter the bank reference for an awaited COD order.' });
  }
  await markRemitted(order, reference(req));
  res.json({ success: true, message: 'Marked as received.' });
});

router.post('/seller-payouts/:id/paid', verifyToken, verifyAdmin, async (req, res) => {
  if (reference(req).length < 6) {
    return res.status(400).json({ success: false, message: 'Enter the bank transfer reference.' });
  }
  const at = new Date();
  const done = await SellerPayout.findOneAndUpdate(
    { _id: req.params.id, status: { $in: ['approved', 'processing'] } },
    {
      status: 'completed',
      $push: { statusHistory: { status: 'completed', at, by: req.user.email, note: reference(req) } },
    }
  ).catch(() => null);
  res
    .status(done ? 200 : 400)
    .json({ success: Boolean(done), message: done ? 'Marked as paid.' : 'Approve it first.' });
});

router.post('/partner-payouts/:partnerId/:id/:decision', verifyToken, verifyAdmin, async (req, res) => {
  const { partnerId, id, decision } = req.params;
  const note = String(req.body?.reason || '')
    .trim()
    .slice(0, 200);
  if (!['approve', 'cancel'].includes(decision) || (decision === 'cancel' && !note)) {
    return res.status(400).json({ success: false, message: 'Give a reason to cancel.' });
  }
  const approve = decision === 'approve';
  const ok = await decidePartnerWithdrawal({ partnerId, withdrawalId: id, approve, note, actor: req.user.email }).catch(
    () => false
  );
  res.status(ok ? 200 : 400).json({ success: ok, message: ok ? 'Done.' : 'This request is no longer waiting.' });
});

export default router;
