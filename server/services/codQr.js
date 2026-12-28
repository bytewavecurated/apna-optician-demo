/*
 * Pay-at-the-door by Razorpay QR: the customer's money goes straight to the
 * platform, never through the delivery partner's hands. A QR lives 5 minutes
 * and takes one payment. Gated on Razorpay keys being present.
 */
import Order from '../models/Order.js';

const keys = () => [process.env.RAZORPAY_KEY_ID, process.env.RAZORPAY_KEY_SECRET];
export const isQrConfigured = () => keys().every(Boolean);
export const isCod = (order) => String(order?.paymentMethod || '').toLowerCase() === 'cod';
export const QR_MINUTES = 5;

const razorpay = async (path, body) => {
  const res = await fetch(`https://api.razorpay.com/v1/payments/${path}`, {
    method: body ? 'POST' : 'GET',
    signal: AbortSignal.timeout(12000),
    headers: {
      Authorization: `Basic ${Buffer.from(keys().join(':')).toString('base64')}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.description || `Razorpay answered ${res.status}`);
  return data;
};

export const paidEnough = (payments, amountDue) =>
  (payments || []).find((p) => p.status === 'captured' && p.amount >= Math.round(amountDue * 100));

/* Looks at every QR ever shown for this order: a customer may pay an older one
   just before it expires. */
export async function confirmQrPayment(order) {
  if (order.cashRemittedAt) return true;
  for (const id of order.codQrIds || []) {
    const { items } = await razorpay(`qr_codes/${id}/payments`);
    const paid = paidEnough(items, order.totalAmount);
    if (paid) {
      const at = new Date();
      Object.assign(order, {
        paymentStatus: 'completed',
        cashCollected: order.totalAmount,
        cashCollectedAt: at,
        cashCollectedBy: 'razorpay-qr',
        cashRemitted: order.totalAmount,
        cashRemittedAt: at,
        cashRemittanceRef: paid.id,
      });
      await order.save();
      return true;
    }
  }
  return false;
}

export async function createQr(order) {
  const closeBy = Math.floor(Date.now() / 1000) + QR_MINUTES * 60;
  const current = order.codQrExpiresAt && order.codQrExpiresAt > new Date();
  if (current) return { image: order.codQrImage, expiresAt: order.codQrExpiresAt };
  const qr = await razorpay('qr_codes', {
    type: 'upi_qr',
    name: 'Apna Optician',
    usage: 'single_use',
    fixed_amount: true,
    payment_amount: Math.round(order.totalAmount * 100),
    description: `Order ${order.orderNumber}`,
    close_by: closeBy,
    notes: { orderId: String(order._id) },
  });
  await Order.updateOne(
    { _id: order._id },
    { $push: { codQrIds: qr.id }, codQrImage: qr.image_url, codQrExpiresAt: new Date(closeBy * 1000) }
  );
  return { image: qr.image_url, expiresAt: new Date(closeBy * 1000) };
}
