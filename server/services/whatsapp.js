/* WhatsApp order updates through Twilio. English only. */
import User from '../models/User.js';
import { WhatsAppSettings, WhatsAppLog } from '../models/WhatsApp.js';

/* Ten digits get the Indian country code; anything unclear is refused. */
const normalisePhone = (raw) => {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  return digits.length > 10 ? `+${digits}` : null;
};

const env = (k) => String(process.env[k] || '').trim();
export const isWhatsAppConfigured = () =>
  Boolean(env('TWILIO_ACCOUNT_SID') && env('TWILIO_AUTH_TOKEN') && env('TWILIO_WHATSAPP_FROM'));

export async function sendWhatsApp(phone, { body, contentSid, variables }) {
  const to = normalisePhone(phone);
  if (!isWhatsAppConfigured()) return { ok: false, error: 'WhatsApp is not configured on the server.' };
  if (!to) return { ok: false, error: 'Not a usable phone number.' };
  const form = new URLSearchParams({ To: `whatsapp:${to}`, From: `whatsapp:${env('TWILIO_WHATSAPP_FROM')}` });
  if (contentSid) {
    form.set('ContentSid', contentSid);
    form.set('ContentVariables', JSON.stringify(variables || {}));
  } else form.set('Body', body);
  try {
    const auth = Buffer.from(`${env('TWILIO_ACCOUNT_SID')}:${env('TWILIO_AUTH_TOKEN')}`).toString('base64');
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env('TWILIO_ACCOUNT_SID')}/Messages.json`, {
      method: 'POST',
      signal: AbortSignal.timeout(12000),
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
    });
    return res.ok ? { ok: true } : { ok: false, error: `Twilio answered ${res.status}` };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

/* Sends only when the admin has switched it on AND the customer has opted in. */
export async function notifyOrderOnWhatsApp(order, status) {
  if (!isWhatsAppConfigured()) return;
  const settings = await WhatsAppSettings.findOne({ key: 'main' });
  if (!settings?.enabled || !settings.statuses.includes(status)) return;
  const user = await User.findById(order.user?._id || order.user).select('phone whatsappOptIn');
  if (!user?.whatsappOptIn) return;
  const number = String(order.orderNumber || order.orderId || '');
  const result = await sendWhatsApp(user.phone, {
    contentSid: settings.templates.get(status),
    variables: { 1: number },
    body: `Apna Optician: your order ${number} is now ${status.replace(/_/g, ' ')}.`,
  });
  await WhatsAppLog.create({ to: `******${String(user.phone).slice(-4)}`, status, order: number, ...result });
}
