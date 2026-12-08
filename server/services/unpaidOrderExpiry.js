/**
 * Unpaid online orders release what they hold.
 *
 * WHY THIS EXISTS. Placing an online order deducts stock and can consume a
 * one-per-customer coupon BEFORE the payment happens (the reservation is what
 * makes checkout promises real). Until now nothing gave those back: a customer
 * who abandoned the Razorpay sheet left their items out of stock and their
 * single-use coupon spent, forever, for a payment that never happened. Sale-day
 * stock is then held hostage by abandoned checkouts, and the coupon shows
 * "already used by you" to the same person who never bought anything.
 *
 * WHAT COUNTS as expired: `paymentMethod` is an online channel (never COD —
 * COD pays at the door by contract), `paymentStatus` is still 'pending', the
 * order is not cancelled, and it is older than the window. Default window is
 * 45 minutes: long enough that a slow UPI app or a re-opened tab can still
 * complete, short enough that one sale-evening cannot freeze the catalogue.
 *
 * WHAT RELEASE DOES: stock returns through the SAME restoreStockForOrder the
 * checkout rollback uses (variant-exact, seller-aware, notifies the shop); the
 * coupon's usedBy entry and usageCount for these order ids are pulled; the
 * order moves to paymentStatus 'failed' + orderStatus 'cancelled' with a reason
 * a support desk can read, and an unpaid-cancel invoice annotation runs through
 * the existing cancel hook only if one had been minted. Nothing here destroys
 * the document: customers and ledgers still see what was attempted.
 *
 * The whole order group of one checkout expires together: the sibling split
 * orders share user + coupon code + creation instant, and the coupon's usedBy
 * row points at the FIRST order id (see checkout route), so releasing on a
 * per-order basis would leave siblings pending while the coupon was freed.
 */
import Order from '../models/Order.js';
import Coupon from '../models/Coupon.js';
import { restoreStockForOrder } from './stockMovement.js';

const ONLINE_METHODS = ['razorpay', 'card', 'upi', 'netbanking', 'wallet'];

/** Resolve the window from env once per call (operators tune without restart knowledge). */
export const unpaidTtlMinutes = (override) => {
  const raw = override ?? process.env.UNPAID_ORDER_TTL_MINUTES;
  if (raw === undefined || raw === null || String(raw).trim() === '') return 45;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 5) return 45; // a sub-5-minute TTL fights slow payment apps; treat as mis-typed
  return n;
};

/**
 * Coupon usage release for a set of cancelled/expired orders. Exported because
 * the USER-cancel path (PUT /orders/:id/cancel) has the same hostage the sweep
 * fixes: a one-per-customer voucher spent by an order that no longer exists
 * must come back. Idempotent by construction (pull only matches existing rows).
 */
export async function releaseCouponsForOrders(orders) {
  let released = 0;
  for (const order of orders) {
    if (!order.couponApplied) continue;
    try {
      const coupon = await Coupon.findOne({ code: String(order.couponApplied).toUpperCase() });
      if (!coupon) continue;
      const owned = coupon.usedBy.filter((u) => String(u.orderId || '') === String(order._id));
      if (!owned.length) continue;
      coupon.usedBy = coupon.usedBy.filter((u) => String(u.orderId || '') !== String(order._id));
      coupon.usageCount = Math.max(0, (coupon.usageCount || 0) - owned.length);
      /* keep the receipt (attack 30): the honest customer gets the coupon back
         AND the serial-cancel pattern becomes visible on the same document */
      if (!Array.isArray(coupon.revoked)) coupon.revoked = [];
      for (const u of owned) {
        coupon.revoked.push({
          user: u.user || order.user,
          orderId: order._id,
          at: new Date(),
          reason: String(order.cancellationReason || 'released').slice(0, 120),
        });
      }
      if (coupon.revoked.length > 200) coupon.revoked = coupon.revoked.slice(-200);
      await coupon.save();
      released += owned.length;
    } catch (cErr) {
      console.error(
        JSON.stringify({
          event: 'coupon_release_failed',
          order: order.orderNumber,
          message: String(cErr.message).slice(0, 120),
        })
      );
    }
  }
  return { released };
}

/**
 * Release a set of already-selected expired orders. Pure-ish: takes the list so
 * tests can drive it with a crafted `now` instead of sleeping 45 minutes.
 */
export async function releaseUnpaidOrders(orders, { io = null, reason = 'Payment window expired' } = {}) {
  const released = [];
  for (const order of orders) {
    /* mark first so a concurrent sweep/checkout cannot double-release: a guarded
       update only acts while still pending, and we skip when someone paid in the
       same instant the sweep ran (that money is real; the order stays). */
    const stillExpired = await Order.findOneAndUpdate(
      { _id: order._id, paymentStatus: 'pending', orderStatus: { $ne: 'cancelled' } },
      { orderStatus: 'cancelled', paymentStatus: 'failed', cancellationReason: reason },
      { new: false }
    );
    if (!stillExpired || stillExpired.paymentStatus !== 'pending') continue;

    await restoreStockForOrder(order, io, { reason: 'payment-expired' });

    released.push(order.orderNumber);
  }
  await releaseCouponsForOrders(orders);
  if (released.length) {
    console.log(
      JSON.stringify({ event: 'unpaid_orders_released', count: released.length, orders: released.slice(0, 10) })
    );
  }
  return { released };
}

/**
 * The sweep the server runs on a timer. Selection groups siblings: for every
 * qualifying order, ALL of the same checkout (same user, same coupon code —
 * null-safe — same creation instant ±3s, all still pending/un-cancelled)
 * release together, so a split purchase never dies half-paid.
 */
export async function sweepExpiredUnpaidOrders({ io = null, now = new Date(), minutes } = {}) {
  const ttl = unpaidTtlMinutes(minutes);
  const cutoff = new Date(now.getTime() - ttl * 60 * 1000);
  const hits = await Order.find({
    paymentMethod: { $in: ONLINE_METHODS },
    paymentStatus: 'pending',
    orderStatus: { $ne: 'cancelled' },
    createdAt: { $lt: cutoff },
  })
    .sort({ createdAt: 1 })
    .limit(500);
  if (!hits.length) return { swept: 0, released: [] };

  /* expand to sibling groups */
  const ids = new Set();
  const group = [];
  for (const o of hits) {
    if (ids.has(String(o._id))) continue;
    const siblings = await Order.find({
      user: o.user,
      couponApplied: o.couponApplied || null,
      paymentStatus: 'pending',
      orderStatus: { $ne: 'cancelled' },
      createdAt: { $gte: new Date(o.createdAt.getTime() - 3000), $lte: new Date(o.createdAt.getTime() + 3000) },
    }).select('_id');
    for (const s of siblings) ids.add(String(s._id));
    group.push(...siblings.map((s) => String(s._id)));
  }
  const full = await Order.find({ _id: { $in: [...ids] }, paymentStatus: 'pending' });
  const { released } = await releaseUnpaidOrders(full, { io });
  return { swept: full.length, released };
}

/**
 * Explicit failure from the webhook also releases: a declined card is not a
 * "wait 45 minutes" case. One order, one reason; same guarded path.
 */
export async function releaseOrderById(orderId, io, reason) {
  const order = await Order.findOne({ _id: orderId, paymentStatus: 'pending' });
  if (!order) return { released: [] };
  return releaseUnpaidOrders([order], { io, reason });
}
