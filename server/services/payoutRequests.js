/**
 * The seller asks; the owner answers.
 *
 * A seller never types an amount. They ask for "everything I have earned" and the
 * server derives the figure from delivered, paid orders that have not already
 * been paid out - so a forged request with an amount in the body changes nothing,
 * because the body is not read for one.
 *
 * Every state change goes through the rules in services/payoutRules.js, which is
 * the same module the admin page and the tests read. A payout that skips a step
 * is refused here rather than discovered later in a reconciliation.
 */
import { awaitingCourierCash } from './courierCash.js';
import mongoose from 'mongoose';
import Order from '../models/Order.js';
import Seller from '../models/Seller.js';
import SellerPayout from '../models/SellerPayout.js';
import SellerBankDetails from '../models/SellerBankDetails.js';
import { checkPayoutRequest, canTransition, rankForSales, dueDateFor, canSell } from './payoutRules.js';
import { sendEmail, notify } from './email.js';

/* The commission rate already used by the existing payout service. */
const COMMISSION_RATE = Number(process.env.SELLER_COMMISSION_RATE) || 0.1;

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/**
 * What this seller has earned and not yet been paid, computed from orders.
 *
 * Deliberately not a stored balance: a stored one drifts the first time an order
 * is refunded, cancelled or re-settled, and the drift is money. The orders are
 * the ledger.
 */
export const sellerEarnings = async (sellerId) => {
  const orders = await Order.find({
    seller: sellerId,
    orderStatus: 'delivered',
    paymentStatus: 'completed',
    payoutProcessed: { $ne: true },
  }).lean();

  let totalSales = 0;
  let platformCommission = 0;
  let fulfilmentCost = 0;

  for (const order of orders.filter((o) => !awaitingCourierCash(o))) {
    const merchandise =
      Number(order.subtotal) ||
      (order.items || []).reduce((sum, i) => sum + Number(i.price || 0) * Number(i.quantity || 0), 0);
    totalSales += merchandise;
    const booked = Number(order.commissionAmount || 0);
    platformCommission += booked > 0 ? booked : merchandise * COMMISSION_RATE;
    fulfilmentCost +=
      order.deliveryAssignmentMode === 'self'
        ? Number(order.deliveryFee || 0)
        : Number(order.shiprocketDeliveryCharge || 0);
  }

  const net = round2(totalSales - platformCommission - fulfilmentCost);

  /*
   * What has already been paid, and what is already asked for but not yet sent.
   *
   * A dashboard that shows only "earned" tells a seller they have money they do
   * not have - the sale they were paid out for last week still counts. The three
   * figures together are the honest picture: earned, in flight, and available.
   */
  const [paid, inFlight] = await Promise.all([
    SellerPayout.aggregate([
      { $match: { seller: new mongoose.Types.ObjectId(String(sellerId)), status: 'completed' } },
      { $group: { _id: null, total: { $sum: '$netAmount' } } },
    ]),
    SellerPayout.aggregate([
      {
        $match: {
          seller: new mongoose.Types.ObjectId(String(sellerId)),
          status: { $in: ['requested', 'approved', 'processing'] },
        },
      },
      { $group: { _id: null, total: { $sum: '$netAmount' } } },
    ]),
  ]);

  const paidOut = round2(paid[0]?.total || 0);
  const pendingPayout = round2(inFlight[0]?.total || 0);
  /* A completed request does not flag its orders, so it must be taken off here
     or the same sales could be asked for again. */
  const done = await SellerPayout.aggregate([
    {
      $match: {
        seller: new mongoose.Types.ObjectId(String(sellerId)),
        status: 'completed',
        requestedAt: { $ne: null },
      },
    },
    { $group: { _id: null, total: { $sum: '$netAmount' } } },
  ]);
  const available = round2(Math.max(0, net - pendingPayout - (done[0]?.total || 0)));

  return {
    orders: orders.length,
    totalSales: round2(totalSales),
    platformCommission: round2(platformCommission),
    fulfilmentCost: round2(fulfilmentCost),
    net,
    paidOut,
    pendingPayout,
    available,
  };
};

/** Sum of requests already open, so a seller cannot ask twice for the same money. */
const openRequestFor = (sellerId) =>
  SellerPayout.findOne({ seller: sellerId, status: { $in: ['requested', 'approved', 'processing'] } });

/**
 * Raise a request for everything owed.
 *
 * Returns a refusal rather than throwing: the route turns it into a status code,
 * and the seller gets a sentence they can act on.
 */
export const requestPayout = async (sellerId) => {
  const seller = await Seller.findById(sellerId).lean();
  if (!seller) return { ok: false, reason: 'no-seller', message: 'Seller not found.' };

  if (!canSell(seller)) {
    return {
      ok: false,
      reason: 'not-verified',
      message: 'Your account is not verified yet. Payouts open once the Apna Optician desk has approved it.',
    };
  }

  const open = await openRequestFor(sellerId);
  if (open) {
    return {
      ok: false,
      reason: 'already-pending',
      message: `A payout request is already open (${open.payoutNumber}).`,
    };
  }

  const bank = await SellerBankDetails.findOne({ seller: sellerId }).lean();
  if (!bank || bank.status !== 'verified') {
    return { ok: false, reason: 'bank-not-verified', message: 'Your bank details must be verified before a payout.' };
  }

  const earned = await sellerEarnings(sellerId);
  /* Ask for what is AVAILABLE, not what is earned: an open request has already
     claimed part of the net, and offering it again would let a seller be paid
     twice for the same orders. */
  const verdict = checkPayoutRequest({ amount: earned.available, balance: earned.available, verified: true });
  if (!verdict.ok) return verdict;

  const rank = rankForSales(seller.totalSales || 0);
  const now = new Date();
  const payout = await SellerPayout.create({
    seller: sellerId,
    payoutNumber: `PAY-${Date.now().toString(36).toUpperCase()}`,
    period: { startDate: now, endDate: now },
    totalSales: earned.totalSales,
    platformCommission: earned.platformCommission,
    deliveryCharges: earned.fulfilmentCost,
    netAmount: verdict.amount,
    requestedAmount: verdict.amount,
    requestedAt: now,
    dueDate: dueDateFor(rank, now),
    rank,
    status: 'requested',
    bankDetails: {
      accountNumber: bank.accountLast4,
      ifscCode: bank.ifsc,
      accountHolderName: bank.accountHolder,
      bankName: bank.bankName,
    },
    statusHistory: [{ status: 'requested', at: now, by: 'seller' }],
  });

  await notify(
    seller.email,
    'Payout request received',
    `We have your request for ₹${verdict.amount}. It is due by ${payout.dueDate.toDateString()}.`
  ).catch(() => {});

  return { ok: true, payout, earnings: earned };
};

/** Admin acknowledges: the seller is told it will be credited shortly. */
export const approvePayout = async (payoutId, by = 'admin') => {
  const payout = await SellerPayout.findById(payoutId);
  if (!payout) return { ok: false, reason: 'not-found', message: 'Payout not found.' };
  if (!canTransition(payout.status, 'approved')) {
    return { ok: false, reason: 'bad-transition', message: `A ${payout.status} payout cannot be approved.` };
  }

  payout.status = 'approved';
  payout.approvedAt = new Date();
  payout.statusHistory.push({ status: 'approved', at: payout.approvedAt, by });
  await payout.save();

  const seller = await Seller.findById(payout.seller).lean();
  if (seller?.email) {
    await sendEmail(
      seller.email,
      'Your payout has been approved',
      `<p>Your payout of <strong>₹${payout.netAmount}</strong> has been approved and will be credited shortly.</p>`
    ).catch(() => {});
  }
  return { ok: true, payout };
};

/** Admin refuses, with a reason the seller can read. */
export const rejectPayout = async (payoutId, reason, by = 'admin') => {
  const payout = await SellerPayout.findById(payoutId);
  if (!payout) return { ok: false, reason: 'not-found', message: 'Payout not found.' };
  if (!canTransition(payout.status, 'rejected')) {
    return { ok: false, reason: 'bad-transition', message: `A ${payout.status} payout cannot be rejected.` };
  }

  payout.status = 'rejected';
  payout.rejectedAt = new Date();
  payout.rejectionReason = String(reason || '').slice(0, 300);
  payout.statusHistory.push({ status: 'rejected', at: payout.rejectedAt, by, note: payout.rejectionReason });
  await payout.save();

  const seller = await Seller.findById(payout.seller).lean();
  if (seller?.email) {
    await sendEmail(
      seller.email,
      'Your payout request could not be processed',
      `<p>Your payout request of ₹${payout.netAmount} was not approved.</p><p>${payout.rejectionReason}</p>`
    ).catch(() => {});
  }
  return { ok: true, payout };
};

export const workingDaysAfter = (date, days) => {
  const d = new Date(date);
  for (let left = days; left > 0;) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) left -= 1;
  }
  return d;
};

/* A request nobody acted on in 7 working days is cancelled so the seller can
   ask again. */
export const expireStalePayoutRequests = async (now = new Date()) => {
  const open = await SellerPayout.find({ status: 'requested' }).select('requestedAt seller netAmount');
  let cancelled = 0;
  for (const row of open) {
    if (!row.requestedAt || workingDaysAfter(row.requestedAt, 7) > now) continue;
    const note = 'Not reviewed within 7 working days. You can request it again.';
    const done = await SellerPayout.findOneAndUpdate(
      { _id: row._id, status: 'requested' },
      {
        status: 'rejected',
        rejectedAt: now,
        rejectionReason: note,
        $push: { statusHistory: { status: 'rejected', at: now, by: 'system', note } },
      }
    );
    if (!done) continue;
    cancelled += 1;
    const seller = await Seller.findById(row.seller).lean();
    const text = `Your payout request of Rs ${row.netAmount} was cancelled. ${note}`;
    if (seller?.email) await sendEmail(seller.email, 'Payout request cancelled', `<p>${text}</p>`).catch(() => {});
    if (seller?.phone) {
      await import('./sms.js').then((m) => m.sendSms(seller.phone, `Apna Optician: ${text}`)).catch(() => {});
    }
  }
  return cancelled;
};
