/*
 * authPolicy — ONE place every login-timing and verification decision lives.
 *
 * Owner doctrine (batched with the console redesign):
 *  - wrong credentials: LOGIN_LOCK_ATTEMPTS failures lock the account for
 *    LOGIN_LOCK_MINUTES (this replaced three different hard-coded 3-minute/
 *    5-minute copies scattered across seven login routes);
 *  - right credentials, too many times: after STEPUP_AFTER_LOGINS successful
 *    password logins since the last verified challenge, a console principal
 *    MUST pass a step-up challenge (email OTP today; phone OTP in production
 *    via STEPUP_CHANNEL — the delivery is ours, no third-party OTP vendor);
 *  - accounts may also carry TOTP (Google Authenticator) — when enrolled it is
 *    ALWAYS the second factor, from the very first login;
 *  - console sessions idle out in CONSOLE_IDLE_DEFAULT_MINUTES (owner set 15);
 *    customer sessions now live CUSTOMER_TOKEN_DAYS (30) — the storefront is
 *    allowed to remember shoppers, consoles are not;
 *  - minors: guardian consent must be younger than GUARDIAN_CONSENT_DAYS and
 *    a minor's same-day order value stays under MINOR_DAILY_SPEND_LIMIT.
 *
 * Every value is env-overridable so staging/production can differ without a
 * code change; the numbers here are the PROMISED defaults the docs quote.
 */
const num = (v, d) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : d;
};

export const LOGIN_LOCK_ATTEMPTS = num(process.env.LOGIN_LOCK_ATTEMPTS, 3);
export const LOGIN_LOCK_MINUTES = num(process.env.LOGIN_LOCK_MINUTES, 2);
export const STEPUP_AFTER_LOGINS = num(process.env.STEPUP_AFTER_LOGINS, 3);
/*
 * The IP-level limiters in front of sign-in and OTP issuance.
 *
 * They were `5 * 60 * 1000` written twice in middleware/rateLimiter.js, with
 * "try again in a few minutes" / "after 5 minutes" typed into the messages - so
 * changing the window changed a number the user could not see, and the sentence
 * went on saying five. Both windows and both sentences come from here now.
 */
export const AUTH_WINDOW_MINUTES = num(process.env.AUTH_WINDOW_MINUTES, 5);
export const AUTH_WINDOW_MAX = num(process.env.AUTH_WINDOW_MAX, 10);
export const OTP_WINDOW_MINUTES = num(process.env.OTP_WINDOW_MINUTES, 5);
export const OTP_WINDOW_MAX = num(process.env.OTP_WINDOW_MAX, 10);
export const STEPUP_CHANNEL =
  String(process.env.STEPUP_CHANNEL || 'email').toLowerCase() === 'phone' ? 'phone' : 'email';
export const CONSOLE_IDLES_DEFAULT_MINUTES = num(process.env.SESSION_IDLE_MINUTES, 15);
export const CUSTOMER_TOKEN_DAYS = num(process.env.CUSTOMER_TOKEN_DAYS, 30);
export const CONSOLE_TOKEN_HOURS = num(process.env.CONSOLE_TOKEN_HOURS, 12);
export const MINOR_DAILY_SPEND_LIMIT = num(process.env.MINOR_DAILY_SPEND_LIMIT, 5000);
export const GUARDIAN_CONSENT_DAYS = num(process.env.GUARDIAN_CONSENT_DAYS, 365);

/** Roles that live in consoles — ALL of them get step-up + idle + binding rules. */
export const CONSOLE_ROLES = [
  'admin',
  'seller',
  'staff',
  'executive',
  'manufacturer',
  'manufacturerSeller',
  'deliveryPartner',
];
