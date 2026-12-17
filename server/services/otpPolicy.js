/**
 * One-time codes: how long they live, and when a new one may be asked for.
 *
 * A code that never expires and can be re-requested without limit is two problems
 * at once - a mailbox filling with codes and a guessing window that never closes.
 * The rules are here, pure, so every console and every route reads the same ones:
 *
 *   - a code is good for 5 minutes;
 *   - a new one may be asked for after 60 seconds, per person;
 *   - asking for a new one KILLS the old one. This is the part that matters most:
 *     without it, "resend" quietly doubles the number of valid codes, and the
 *     older code - possibly already seen by someone else - keeps working.
 */
export const OTP_TTL_SECONDS = Number(process.env.OTP_TTL_SECONDS) || 300;
export const OTP_RESEND_COOLDOWN_SECONDS = Number(process.env.OTP_RESEND_COOLDOWN_SECONDS) || 60;

const now = (at) => (at ? new Date(at).getTime() : Date.now());

/** Has this code passed its 5 minutes? */
export const isExpired = (issuedAt, at) => {
  if (!issuedAt) return true;
  return now(at) - new Date(issuedAt).getTime() > OTP_TTL_SECONDS * 1000;
};

/** Seconds until the code dies, never negative. */
export const secondsLeft = (issuedAt, at) => {
  if (!issuedAt) return 0;
  return Math.max(0, Math.ceil((new Date(issuedAt).getTime() + OTP_TTL_SECONDS * 1000 - now(at)) / 1000));
};

/** Seconds until a new code may be requested, never negative. */
export const cooldownLeft = (lastSentAt, at) => {
  if (!lastSentAt) return 0;
  return Math.max(0, Math.ceil((new Date(lastSentAt).getTime() + OTP_RESEND_COOLDOWN_SECONDS * 1000 - now(at)) / 1000));
};

/**
 * May this person ask for a new code right now?
 *
 * Returns the wait, so the screen can count down rather than just refusing - "you
 * can ask again in 43 seconds" is actionable; "too many requests" is not.
 */
export const canResend = ({ lastSentAt, at } = {}) => {
  const wait = cooldownLeft(lastSentAt, at);
  if (wait > 0) {
    return {
      ok: false,
      reason: 'cooldown',
      retryAfterSeconds: wait,
      message: `Please wait ${wait}s before requesting a new code.`,
    };
  }
  return { ok: true, retryAfterSeconds: 0 };
};

/**
 * Should this submitted code be accepted?
 *
 * Every reason is separate so the caller can answer usefully, and the expiry is
 * checked BEFORE the value: an expired code is refused whatever it says, which
 * stops a leaked code from being useful indefinitely.
 */
export const verifyOtp = ({ given, expected, issuedAt, at } = {}) => {
  if (!expected || !issuedAt)
    return { ok: false, reason: 'no-code', message: 'No code is outstanding. Request a new one.' };
  if (isExpired(issuedAt, at))
    return { ok: false, reason: 'expired', message: 'That code has expired. Request a new one.' };
  const a = String(given ?? '').trim();
  const b = String(expected ?? '').trim();
  if (!a || a !== b) return { ok: false, reason: 'mismatch', message: 'That code is not correct.' };
  return { ok: true };
};

/**
 * Issue a replacement.
 *
 * The caller stores `code` and `issuedAt` on the record; the important part is
 * that it OVERWRITES the previous pair, so exactly one code is ever live.
 */
export const issueOtp = ({ generate, at } = {}) => ({
  code: typeof generate === 'function' ? generate() : undefined,
  issuedAt: at ? new Date(at) : new Date(),
  expiresAt: new Date(now(at) + OTP_TTL_SECONDS * 1000),
  supersedesPrevious: true,
});
