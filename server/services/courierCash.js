/* Cash a courier collected for us, tracked until their bank reference arrives. */
import axios from 'axios';
import Order from '../models/Order.js';
import { authenticate } from './shiprocket.js';

export const awaitingCourierCash = (order) =>
  String(order.paymentMethod).toLowerCase() === 'cod' && Boolean(order.shiprocketOrderId) && !order.cashRemittedAt;

export async function markRemitted(order, reference) {
  Object.assign(order, {
    paymentStatus: 'completed',
    cashCollected: order.totalAmount,
    cashRemitted: order.totalAmount,
    cashRemittedAt: new Date(),
    cashRemittanceRef: String(reference).slice(0, 80),
  });
  await order.save();
}

/* Shiprocket has no remittance feed: each delivered COD order is asked for its
   bank reference (UTR). Anything unclear stays unpaid. */
export async function syncCourierCash(limit = 100) {
  const auth = await authenticate();
  if (!auth?.success) return { ok: false, message: 'Shiprocket is not connected.' };
  const orders = await Order.find({
    paymentMethod: 'cod',
    orderStatus: 'delivered',
    shiprocketOrderId: { $exists: true, $ne: '' },
    cashRemittedAt: null,
  })
    .sort({ deliveredAt: 1 })
    .limit(limit);
  let paid = 0;
  let failed = 0;
  for (const order of orders) {
    try {
      const { data } = await axios.get(
        `https://apiv2.shiprocket.in/v1/external/orders/show/${encodeURIComponent(order.shiprocketOrderId)}`,
        { headers: { Authorization: `Bearer ${auth.token}` }, timeout: 8000 }
      );
      const utr = String(data?.data?.remittance_utr || '').trim();
      if (utr.length < 6) continue;
      await markRemitted(order, utr);
      paid += 1;
    } catch {
      failed += 1;
    }
  }
  return { ok: true, message: `Checked ${orders.length}, received ${paid}, could not read ${failed}.` };
}
