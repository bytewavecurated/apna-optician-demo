import { roleForPath, actionForPath, outcomeForStatus, recordAuthEvent } from '../services/authAudit.js';

/**
 * Every sign-in step, recorded once, for every role.
 *
 * This is a middleware rather than a line in each route on purpose. There are
 * eight consoles, each with a password step, an OTP step and a verify step; the
 * first version of this would have been twenty-four call sites, and the
 * twenty-fifth - the console added next quarter - would have been forgotten.
 * Here it is one hook that reads the URL and the status code.
 *
 * It records AFTER the response is flushed (`finish`), so it can never add
 * latency to a sign-in, and it stores no secret: no password, no code, no
 * digest - the email, the IP, the user agent, the route, the status and how
 * long it took.
 */
const AUTH_PATH =
  /(^|\/)(login|verify-login-otp|verify-otp|verify-stepup|send-otp|resend-otp|forgot-password|reset-password)$/i;

export default function authAudit(req, res, next) {
  if (!AUTH_PATH.test(req.path || '')) return next();

  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    try {
      const ms = Number((process.hrtime.bigint() - startedAt) / 1_000_000n);
      const email = req.body?.email || req.body?.phone || req.body?.identifier || '';
      recordAuthEvent({
        role: roleForPath(req.baseUrl + req.path),
        email,
        action: actionForPath(req.baseUrl + req.path),
        outcome: outcomeForStatus(res.statusCode),
        status: res.statusCode,
        reason: res.locals?.authReason || '',
        ip: req.ip,
        userAgent: req.headers['user-agent'],
        path: req.baseUrl + req.path,
        ms,
      });
    } catch {
      /* a logger must never break the thing it logs */
    }
  });
  next();
}
