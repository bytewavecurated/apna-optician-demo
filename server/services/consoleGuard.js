/*
 * The one decision every console login must make after a correct password:
 * allow (and count), or challenge (step-up/2FA). Lives in a service because
 * SEVEN routes were about to copy the same twelve lines - the exact pattern
 * that produced seven different lockout durations in the first place.
 */
import { evaluateLogin } from './mfa.js';
import { createChallenge } from '../routes/mfa.js';
import { mailUsable } from './email.js';
import SecurityAudit from '../models/SecurityAudit.js';
import { isProduction } from '../config/authMode.js';
import { isDemoMode } from '../config/demoMode.js';

export async function consoleSecondFactor(type, doc) {
  // Demo clone: the password is the whole door. See config/demoMode.js.
  if (isDemoMode()) return { allow: true };
  const verdict = await evaluateLogin(type, doc._id, doc);
  if (verdict.kind === 'none') return { allow: true };
  const via = verdict.kind === 'totp' ? 'totp' : verdict.channel === 'phone' ? 'phone' : 'email';
  /*
   * Bootstrap break-glass (owner lockout incident, this batch): an e-mail
   * step-up on a machine where NO mail transport is configured would strand
   * even the platform's own founder account - challenged, unsendable, no
   * other factor enrolled. For the single documented bootstrap admin address
   * (ADMIN_EMAIL, defaulting to the seeded owner account) we therefore let
   * the password through EXCEPT once an authenticator is enrolled - and the
   * exception is not silent: it logs at boot-grade level and writes one
   * SecurityAudit row per use, visible on the Security Desk. Everyone else
   * without mail gets the honest 503 sentence, which is correct for them:
   * a recovery desk exists precisely so this door is never widened.
   */
  const bootstrapMail = String(process.env.ADMIN_EMAIL || 'admin@apnaoptician.in').toLowerCase();
  /* the seeded demo console account shares the same chicken-and-egg problem
     on a mail-less machine (its password is public anyway, so an unsendable
     step-up buys nothing there beyond stranding the owner) */
  const consoleSeeds = ['samedayopticians@gmail.com'];
  const who = String(doc.email || '').toLowerCase();
  if (
    via === 'email' &&
    verdict.kind !== 'totp' &&
    (who === bootstrapMail || consoleSeeds.includes(who)) &&
    isProduction() &&
    !(await mailUsable())
  ) {
    console.warn(
      JSON.stringify({
        event: 'stepup_break_glass',
        type,
        email: doc.email,
        note: 'mail transport unconfigured; bootstrap admin allowed; enroll TOTP to retire this path',
      })
    );
    await SecurityAudit.create({
      actor: 'system:consoleGuard',
      action: 'stepup-break-glass',
      target: String(doc.email),
      detail: { reason: 'mail transport unconfigured on this machine' },
    }).catch(() => {});
    return { allow: true, breakGlass: true };
  }
  const challenge = await createChallenge(type, doc, via);
  return { allow: false, challenge };
}
