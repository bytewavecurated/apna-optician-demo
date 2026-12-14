/**
 * Cash on delivery: the one place money moves the wrong way.
 *
 * On a prepaid order the platform already has the money and pays the partner out
 * of it. On a COD order the PARTNER has the money, and owes the platform
 * everything except their own ride. That inversion is where a cash business
 * leaks, so the arithmetic lives here, in one pure module, with the settlement
 * checked against the order rather than typed in by anyone.
 *
 * Two hard rules from the owner:
 *   - a ride cannot be completed without the customer's 4-digit delivery code;
 *   - the partner pays what they owe BEFORE the ride closes, by any method.
 *
 * Both are enforced here so a screen cannot forget them.
 */
import crypto from 'node:crypto';

/** What a COD order should collect from the customer. */
export const codCollectable = ({ grandTotal } = {}) => {
  const total = Number(grandTotal);
  if (!Number.isFinite(total) || total <= 0) throw new Error('codCollectable needs a positive grandTotal');
  return Math.round(total * 100) / 100;
};

/**
 * What the partner must remit once the cash is in hand.
 *
 * They collected `cashCollected`; they keep their own ride earning; the platform
 * gets the rest. If the earning exceeds the cash - a tiny order, a long ride -
 * the partner owes nothing and the platform owes THEM, which is reported rather
 * than silently clamped to zero, because a partner who is quietly shorted every
 * long cheap ride stops taking them.
 */
export const partnerRemittance = ({ cashCollected, partnerEarning } = {}) => {
  const cash = Math.round(Number(cashCollected || 0) * 100) / 100;
  const earning = Math.round(Number(partnerEarning || 0) * 100) / 100;
  if (!Number.isFinite(cash) || !Number.isFinite(earning)) throw new Error('partnerRemittance needs numbers');

  const owed = Math.round((cash - earning) * 100) / 100;
  return {
    cashCollected: cash,
    partnerEarning: earning,
    partnerOwesPlatform: Math.max(0, owed),
    platformOwesPartner: Math.max(0, Math.round(-owed * 100) / 100),
    balanced: owed === 0,
  };
};

/* ── the delivery code ─────────────────────────────────────────────────── */

/** Six digits by default; the owner asked for four on delivery. */
export const DELIVERY_CODE_LENGTH = 4;

export const generateDeliveryCode = (length = DELIVERY_CODE_LENGTH) => {
  const max = 10 ** length;
  return String(crypto.randomInt(0, max)).padStart(length, '0');
};

/** Compare without leaking how many digits matched. */
export const codeMatches = (given, expected) => {
  const a = String(given ?? '').trim();
  const b = String(expected ?? '').trim();
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
};

/** How long a delivery code stays valid after the order is placed. */
export const DELIVERY_CODE_TTL_HOURS = Number(process.env.DELIVERY_CODE_TTL_HOURS) || 72;

export const codeExpired = (issuedAt, now = new Date()) => {
  if (!issuedAt) return true;
  const age = new Date(now).getTime() - new Date(issuedAt).getTime();
  return age > DELIVERY_CODE_TTL_HOURS * 60 * 60 * 1000;
};

/**
 * May this ride be closed?
 *
 * Everything that must be true, in one answer, so no screen has to remember the
 * list: the code is right, it has not expired, too many wrong tries have not
 * burned it, and - on a COD order - the partner has remitted what they owe.
 */
export const canCompleteRide = ({
  paymentMethod,
  givenCode,
  expectedCode,
  codeIssuedAt,
  wrongAttempts = 0,
  remitted = false,
  now = new Date(),
} = {}) => {
  const fail = (reason, message) => ({ ok: false, reason, message });

  if (wrongAttempts >= 5) {
    return fail('code-burned', 'Too many incorrect codes. Contact support to close this delivery.');
  }
  if (!expectedCode) return fail('no-code', 'This order has no delivery code on record.');
  if (codeExpired(codeIssuedAt, now)) {
    return fail('code-expired', 'The delivery code has expired. Contact support to close this delivery.');
  }
  if (!codeMatches(givenCode, expectedCode)) {
    return fail('code-mismatch', 'That code does not match. Ask the customer for the 4-digit code on their email.');
  }
  if (String(paymentMethod).toLowerCase() === 'cod' && !remitted) {
    return fail('cash-not-remitted', 'Pay the amount collected to Apna Optician before completing this delivery.');
  }
  return { ok: true };
};

/** The reference a COD remittance is recorded against. */
export const remittanceReference = ({ orderNumber, partnerId }) =>
  `COD-${String(orderNumber || '').slice(0, 20)}-${String(partnerId || '').slice(-6)}`;
