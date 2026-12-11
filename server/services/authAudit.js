import AuthEvent from '../models/AuthEvent.js';

/**
 * Which console a URL belongs to.
 *
 * Derived from the mount prefix rather than passed in at every call site, so a
 * new console is covered the day its router is mounted and cannot be forgotten
 * by whoever adds the next login route. Order matters: the most specific
 * prefixes first (`/api/manufacturer-seller` before `/api/manufacturer`).
 */
const ROLE_PREFIXES = [
  ['/api/admin/auth', 'admin'],
  ['/api/admin', 'admin'],
  ['/api/manufacturer-seller', 'manufacturerSeller'],
  ['/api/manufacturer', 'manufacturer'],
  ['/api/delivery-partner', 'deliveryPartner'],
  ['/api/executive', 'executive'],
  ['/api/seller', 'seller'],
  ['/api/staff', 'staff'],
  ['/api/auth', 'customer'],
];

export const roleForPath = (path = '') => {
  const hit = ROLE_PREFIXES.find(([prefix]) => path.startsWith(prefix));
  return hit ? hit[1] : 'unknown';
};

/**
 * What was attempted, from the route.
 *
 * `verify-otp` and `verify-login-otp` are the second half of a sign-in; `login`
 * is the password step; `forgot-password` / `reset-password` are the reset flow.
 * Anything else under an auth prefix is still worth a row, so it is recorded as
 * a password attempt rather than dropped.
 */
export const actionForPath = (path = '') => {
  if (/verify.*otp|verify-stepup|mfa\/verify/i.test(path)) return 'otp_verify';
  if (/forgot|reset-password|reset\b/i.test(path)) return 'reset_request';
  if (/send-otp|resend/i.test(path)) return 'otp_request';
  return 'password';
};

export const outcomeForStatus = (status) => {
  if (status >= 200 && status < 400) return 'success';
  if (status === 423) return 'locked';
  if (status === 429) return 'throttled';
  return 'failure';
};

/**
 * Record one attempt. Never throws, never blocks the response.
 *
 * A logging failure must not become a sign-in failure: the row is written after
 * the response has gone out, and any error is swallowed with a console line.
 */
export const recordAuthEvent = (fields) => {
  const doc = {
    at: new Date(),
    role: fields.role || 'unknown',
    email: String(fields.email || '')
      .trim()
      .toLowerCase()
      .slice(0, 160),
    action: fields.action || 'password',
    outcome: fields.outcome || 'failure',
    status: Number(fields.status) || 0,
    reason: String(fields.reason || '').slice(0, 200),
    ip: String(fields.ip || '').slice(0, 60),
    userAgent: String(fields.userAgent || '').slice(0, 200),
    path: String(fields.path || '').slice(0, 160),
    ms: Number(fields.ms) || 0,
  };
  AuthEvent.create(doc).catch((error) => {
    console.error(JSON.stringify({ event: 'auth_event_write_failed', message: String(error?.message).slice(0, 140) }));
  });
  return doc;
};
