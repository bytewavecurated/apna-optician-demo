/**
 * Telling a seller an order is waiting for them.
 *
 * One offer is four messages, and they fail independently: the in-app bell is
 * what the seller sees while the dashboard is open, the email is what reaches
 * them when it is not, the SMS is what reaches a phone in a shop with no laptop
 * open, and the socket emit is what makes the bell ring without a refresh.
 *
 * A failure in any one must not stop the others - a dead mail server should not
 * cost a seller the order - so each is caught and reported rather than thrown.
 * What matters is that the OFFER stands: the order is assigned and the clock is
 * running whether or not a message arrived.
 */
import { notifySeller } from './notifications.js';
import { notify } from './email.js';

/** The sentence used everywhere, so the bell and the email cannot disagree. */
export const offerMessage = ({ orderNumber, minutes, distanceKm, amount }) => {
  const parts = [`Order ${orderNumber} is waiting for you.`];
  if (Number.isFinite(Number(distanceKm))) parts.push(`${Number(distanceKm).toFixed(1)} km away.`);
  if (Number.isFinite(Number(amount))) parts.push(`Worth ₹${Number(amount).toLocaleString('en-IN')}.`);
  parts.push(`Accept within ${minutes} minutes or it moves to another shop.`);
  return parts.join(' ');
};

/**
 * Announce one offer on every channel.
 *
 * Returns what each channel did, which is what the caller logs - "the bell rang
 * but the email bounced" is a fact worth having, and the opposite of it is a lie.
 */
export const announceOffer = async ({ order, seller, minutes, io = null }) => {
  const message = offerMessage({
    orderNumber: order.orderNumber,
    minutes,
    distanceKm: order.assignmentDistance,
    amount: order.totalAmount,
  });
  const title = 'New order waiting';
  const outcome = { inApp: false, email: false, sms: false };

  /* In-app first: it is the cheapest and the one that rings without a refresh. */
  try {
    await notifySeller({
      sellerId: seller._id,
      title,
      message,
      type: 'order',
      data: { orderId: String(order._id), orderNumber: order.orderNumber, deadline: order.assignmentDeadline },
      io,
    });
    outcome.inApp = true;
  } catch (error) {
    console.error(
      JSON.stringify({
        event: 'offer_inapp_failed',
        order: order.orderNumber,
        message: String(error?.message).slice(0, 120),
      })
    );
  }

  try {
    await notify(seller.email, title, message);
    outcome.email = true;
  } catch (error) {
    console.error(
      JSON.stringify({
        event: 'offer_email_failed',
        order: order.orderNumber,
        message: String(error?.message).slice(0, 120),
      })
    );
  }

  /* SMS last, and only when a number exists and Twilio is configured - an offer
     must never wait on a text. */
  if (seller.phone) {
    try {
      /* Loaded lazily on purpose: SMS is configured on the production repo only,
         and a repo without services/sms.js must still boot. A static import made
         the whole API fail to start on the demo build. */
      const { sendSms, isSmsConfigured } = await import('./sms.js');
      if (isSmsConfigured()) {
        const sms = await sendSms(seller.phone, message.slice(0, 300), 'order offer');
        outcome.sms = Boolean(sms?.success);
      }
    } catch (error) {
      console.error(
        JSON.stringify({
          event: 'offer_sms_failed',
          order: order.orderNumber,
          message: String(error?.message).slice(0, 120),
        })
      );
    }
  }

  return outcome;
};
