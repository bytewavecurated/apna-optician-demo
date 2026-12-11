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
import { stepUpBreakGlassAllowed } from '../config/authMode.js';
import { isDemoMode, demoOtpRequired } from '../config/demoMode.js';

export async function consoleSecondFactor(type, doc) {
  // Demo clone: the password is the whole door - unless DEMO_REQUIRE_OTP asks
  // for the second factor to be demonstrated. See config/demoMode.js.
  if (isDemoMode() && !demoOtpRequired()) return { allow: true };
  const verdict = await evaluateLogin(type, doc._id, doc);
  if (verdict.kind === 'none') return { allow: true };
  const via = verdict.kind === 'totp' ? 'totp' : verdict.channel === 'phone' ? 'phone' : 'email';
  /*
   * WHO the platform itself provisioned, and therefore who must never be
   * stranded by its own mailer: the documented bootstrap address (ADMIN_EMAIL),
   * the first administrator the app creates from BOOTSTRAP_ADMIN_EMAIL, and the
   * seeded console account.
   */
  const ownerEmails = [
    String(process.env.ADMIN_EMAIL || 'admin@apnaoptician.in'),
    String(process.env.BOOTSTRAP_ADMIN_EMAIL || ''),
    'samedayopticians@gmail.com',
  ]
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const who = String(doc.email || '').toLowerCase();
  /*
   * Both conditions are required, and both are deliberate:
   *   isPlatformOwner        - an account the platform itself provisioned;
   *   stepUpBreakGlassAllowed - a human put STEPUP_BREAK_GLASS=true in the env.
   * The switch is off by default, so a production box with a broken mailer still
   * refuses (the pilot drill asserts exactly that). It is on when an operator
   * says so, which is the only way a self-hosted install gets back into its own
   * admin panel after the mailer breaks.
   */
  const isOwnerAddress = ownerEmails.includes(who);
  const isPlatformOwner = isOwnerAddress && stepUpBreakGlassAllowed();
  const stepUpByEmail = via === 'email' && verdict.kind !== 'totp';

  /*
   * The break-glass, in one place, so both ways of losing the mailer use it.
   *
   * It is narrow on purpose: a platform-provisioned address, an email step-up
   * (never an enrolled authenticator), and a mailer that cannot deliver. Every
   * use logs at warn level and writes a SecurityAudit row the Security Desk
   * shows, so a door that opened is a door someone can see.
   */
  const breakGlass = async (reason) => {
    console.warn(
      JSON.stringify({
        event: 'stepup_break_glass',
        type,
        email: doc.email,
        reason,
        note: 'platform owner allowed past step-up; fix the mail transport or enroll TOTP to retire this path',
      })
    );
    await SecurityAudit.create({
      actor: 'system:consoleGuard',
      action: 'stepup-break-glass',
      target: String(doc.email),
      detail: { reason },
    }).catch(() => {});
    return { allow: true, breakGlass: true, breakGlassReason: reason };
  };

  /* (1) no transport at all */
  if (stepUpByEmail && isPlatformOwner && !(await mailUsable())) {
    return breakGlass('mail transport not configured on this machine');
  }

  const challenge = await createChallenge(type, doc, via);

  /*
   * (2) a transport that exists and does not work.
   *
   * `mailUsable()` answers "is SMTP configured", not "does it deliver".
   * Wrong credentials, a blocked port or a dead relay all pass that check and
   * then fail the send - and the old code handed the owner a challenge whose
   * code could never arrive, i.e. a permanent lockout caused by a mailer.
   */
  if (stepUpByEmail && challenge.delivered === false) {
    const why = challenge.deliveryError || challenge.deliveryReason || 'send-failed';
    if (isPlatformOwner) return breakGlass(`mail delivery failed: ${why}`);

    /*
     * Everyone else keeps the honest refusal - a recovery desk exists precisely
     * so this door is never widened for arbitrary accounts - but the sentence
     * now names the fault and the exact command that unblocks them, instead of
     * leaving them to guess.
     */
    return {
      allow: false,
      challenge: {
        ...challenge,
        message:
          `${challenge.message} The mail transport on this server is failing (${why}). ` +
          (isOwnerAddress
            ? `This IS the platform owner account, so setting STEPUP_BREAK_GLASS=true in the server environment ` +
              'and restarting is enough to sign in. '
            : `An operator can clear this account from the server with: node scripts/reset_operator.mjs --email ${doc.email}. `) +
          'Fixing the mail transport clears this permanently: Gmail needs a 16-character App Password, ' +
          'not the account password.',
      },
    };
  }

  return { allow: false, challenge };
}
