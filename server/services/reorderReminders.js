/* Email a contact-lens buyer who asked for it, shortly before they run out. */
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import { sendEmail } from './email.js';

const PERIOD_DAYS = { daily: 1, weekly: 7, biweekly: 14, monthly: 30, quarterly: 90, halfyearly: 180, yearly: 365 };
const DAY = 864e5;

/* Assumes both eyes use the same box. */
export const supplyDays = (contactLens, boxes) =>
  Math.floor(
    ((contactLens?.lensesPerBox || 0) * (Number(boxes) || 0) * (PERIOD_DAYS[contactLens?.replacementPeriod] || 0)) / 2
  );

export const reminderDue = (deliveredAt, days, now = new Date()) => {
  const age = (now - new Date(deliveredAt)) / DAY;
  return days > 0 && age >= days * 0.8 && age <= days * 1.5;
};

export async function sendReorderReminders(now = new Date()) {
  const buyers = await User.find({ reorderReminders: true }).select('email').limit(5000).lean();
  let sent = 0;
  for (const buyer of buyers) {
    const orders = await Order.find({ user: buyer._id, orderStatus: 'delivered', reorderRemindedAt: null }).lean();
    for (const order of orders) {
      for (const item of order.items || []) {
        const product = await Product.findById(item.product).select('title contactLens').lean();
        const days = supplyDays(product?.contactLens, item.quantity);
        if (!order.deliveredAt || !reminderDue(order.deliveredAt, days, now)) continue;
        const claimed = await Order.updateOne({ _id: order._id, reorderRemindedAt: null }, { reorderRemindedAt: now });
        if (!claimed.modifiedCount) break;
        await sendEmail(
          buyer.email,
          'Time to reorder your contact lenses',
          `<p>Your lenses from order ${order.orderNumber} may be running low. You can reorder them on Apna Optician.</p>
           <p>To stop these emails, untick reorder reminders on your orders page.</p>`
        ).catch(() => {});
        sent += 1;
        break;
      }
    }
  }
  return sent;
}
