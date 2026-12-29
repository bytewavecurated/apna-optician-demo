/*
 * Lens orders priced after a seller is assigned (LENS_PAY_AFTER_ASSIGNMENT=true):
 *   order placed at the average price, with the buyer's consent to COD
 *   -> seller assigned: only the lens price changes to that seller's
 *   -> buyer has 10 minutes to pay online, keep COD or cancel
 *   -> no answer: cash on delivery.
 */
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import SellerStock from '../models/SellerStock.js';
import User from '../models/User.js';
import { designOf, lensOptionsFor } from './lensOffers.js';
import { lensPriceWithBase } from './lensPricing.js';
import { sendEmail } from './email.js';

export const CHOICE_MINUTES = 10;
export const isPayLaterOn = () => process.env.LENS_PAY_AFTER_ASSIGNMENT === 'true';

const listed = { isListed: true, $or: [{ 'listing.brandLinked': { $ne: true } }, { 'listing.state': 'live' }] };
const isSpectacle = (lens) => lens?.kind === 'spectacle' && Boolean(designOf(lens.lensType || lens.lensPackage));
export const needsSellerPrice = (product, lens) => isSpectacle(lens) || Boolean(product?.contactLens);

/* The price shown before any seller is chosen: the average across sellers. */
export async function estimateLine(product, lens, basePrice) {
  if (!needsSellerPrice(product, lens)) return { price: basePrice + (Number(lens?.unitPrice) || 0), lens };
  if (product.contactLens) {
    const rows = await SellerStock.find({ product: product._id, ...listed })
      .select('sellingPrice')
      .lean();
    const prices = rows.map((r) => Number(r.sellingPrice)).filter((n) => n > 0);
    const average = prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : basePrice;
    return { price: average, lens };
  }
  const design = designOf(lens.lensType || lens.lensPackage);
  const offer = (await lensOptionsFor(product._id)).find((o) => o.type === design);
  const unitPrice = offer ? lensPriceWithBase(lens, offer.price) : Number(lens.unitPrice) || 0;
  return { price: basePrice + unitPrice, lens: { ...lens, unitPrice } };
}

const invoice = async (order) => {
  try {
    const { issueOrderInvoices } = await import('./invoiceEngine.js');
    await issueOrderInvoices(order, { stage: 'issued' });
  } catch (error) {
    console.error('Invoice after payment choice failed:', error.message);
  }
};

export async function repriceForSeller(orderId, sellerId, now = new Date()) {
  const order = await Order.findById(orderId?._id || orderId);
  if (!order || !['awaiting_seller', 'awaiting_customer'].includes(order.payChoice?.status)) return null;
  let delta = 0;
  for (const item of order.items) {
    const product = await Product.findById(item.product).select('contactLens').lean();
    if (!needsSellerPrice(product, item.lens)) continue;
    const stock = await SellerStock.findOne({ seller: sellerId, product: item.product, ...listed }).lean();
    let price = item.price;
    if (product?.contactLens) {
      if (stock?.sellingPrice > 0) price = stock.sellingPrice;
    } else {
      const base = stock?.lensPrices?.[designOf(item.lens.lensType || item.lens.lensPackage)];
      if (base > 0) {
        const unitPrice = lensPriceWithBase(item.lens, base);
        price = item.price - (Number(item.lens.unitPrice) || 0) + unitPrice;
        item.lens = { ...(item.lens.toObject?.() || item.lens), unitPrice };
      }
    }
    delta += (price - item.price) * item.quantity;
    item.price = price;
  }
  order.seller = sellerId;
  order.subtotal += delta;
  order.totalAmount += delta;
  const net = order.subtotal - (order.couponDiscount || 0);
  order.commissionAmount = Math.round((net * (order.commissionPercentage || 0)) / 100);
  order.sellerPayoutAmount = net - order.commissionAmount;
  order.payChoice.status = 'awaiting_customer';
  order.payChoice.deadline = new Date(now.getTime() + CHOICE_MINUTES * 60 * 1000);
  order.markModified('items');
  await order.save();

  const buyer = await User.findById(order.user).select('email phone').lean();
  const text = `Order ${order.orderNumber}: the final price is Rs ${order.totalAmount}. Within ${CHOICE_MINUTES} minutes, open your orders page to pay online or cancel. Otherwise it becomes cash on delivery.`;
  if (buyer?.email) sendEmail(buyer.email, 'Your final price is ready', `<p>${text}</p>`).catch(() => {});
  if (buyer?.phone) import('./sms.js').then((m) => m.sendSms(buyer.phone, text)).catch(() => {});
  return order;
}

export async function settleChoice(order, status) {
  order.payChoice.status = status;
  if (status === 'online') {
    /* The cash-handling charge only applies to cash. */
    order.totalAmount -= order.codFee || 0;
    order.codFee = 0;
    order.paymentMethod = 'razorpay';
    order.paymentStatus = 'completed';
  }
  await order.save();
  await invoice(order);
  return order;
}

/* A browser can close after paying and before confirming, so Razorpay is asked
   directly. Returns the captured payment id, '' if none, null if unknown. */
export async function capturedPayment(gatewayOrderId) {
  try {
    const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64');
    const res = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(gatewayOrderId)}/payments`, {
      headers: { Authorization: `Basic ${auth}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const { items } = await res.json();
    return (items || []).find((p) => p.status === 'captured')?.id || '';
  } catch {
    return null;
  }
}

/* Picks up payments that arrived after the order had already fallen back to COD. */
export async function recoverLatePayments(lookup = capturedPayment, now = new Date()) {
  const orders = await Order.find({
    'payChoice.status': 'cod',
    'payChoice.gatewayOrderId': { $ne: '' },
    'payChoice.deadline': { $gt: new Date(now.getTime() - 24 * 3600e3) },
    orderStatus: { $nin: ['cancelled', 'delivered'] },
  });
  let found = 0;
  for (const order of orders) {
    const paymentId = await lookup(order.payChoice.gatewayOrderId);
    if (!paymentId) continue;
    order.paymentId = paymentId;
    await settleChoice(order, 'online');
    found += 1;
  }
  return found;
}

export async function defaultToCod(now = new Date(), lookup = capturedPayment) {
  const due = await Order.find({
    'payChoice.status': 'awaiting_customer',
    'payChoice.deadline': { $lt: now },
    orderStatus: { $ne: 'cancelled' },
  });
  for (const order of due) {
    const gatewayId = order.payChoice.gatewayOrderId;
    const paymentId = gatewayId ? await lookup(gatewayId) : '';
    if (paymentId) order.paymentId = paymentId;
    /* Unknown (Razorpay unreachable) still becomes COD; the recovery pass looks again. */
    await settleChoice(order, paymentId ? 'online' : 'cod');
  }
  return due.length;
}
