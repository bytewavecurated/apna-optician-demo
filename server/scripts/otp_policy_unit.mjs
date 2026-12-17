#!/usr/bin/env node
/**
 * One-time codes: expiry, cooldown, and the rule that matters most - a resend
 * invalidates the code it replaces.
 */
import {
  OTP_TTL_SECONDS,
  OTP_RESEND_COOLDOWN_SECONDS,
  isExpired,
  secondsLeft,
  cooldownLeft,
  canResend,
  verifyOtp,
  issueOtp,
} from '../services/otpPolicy.js';

let pass = 0;
const fails = [];
const check = (name, ok, detail = '') => (ok ? (pass += 1) : fails.push(`${name}${detail ? ` :: ${detail}` : ''}`));
const eq = (name, a, b) => check(name, a === b, `expected ${b}, got ${a}`);

const t0 = new Date('2026-01-01T00:00:00Z');
const at = (ms) => new Date(t0.getTime() + ms);

/* ── the stated rules ─────────────────────────────────────────────────── */
eq('a code lives 5 minutes', OTP_TTL_SECONDS, 300);
eq('a new code may be asked for after 60 seconds', OTP_RESEND_COOLDOWN_SECONDS, 60);

/* ── expiry ───────────────────────────────────────────────────────────── */
check('fresh is not expired', !isExpired(t0, at(0)));
check('4m59s is still good', !isExpired(t0, at(299000)));
check('5m01s is expired', isExpired(t0, at(301000)));
check('no issue date counts as expired', isExpired(null));
eq('seconds left at the start', secondsLeft(t0, at(0)), 300);
eq('seconds left at 4 minutes', secondsLeft(t0, at(240000)), 60);
eq('seconds left never goes negative', secondsLeft(t0, at(400000)), 0);

/* ── cooldown ─────────────────────────────────────────────────────────── */
eq('a new code is refused at 30 seconds', canResend({ lastSentAt: t0, at: at(30000) }).ok, false);
eq('and says how long to wait', canResend({ lastSentAt: t0, at: at(30000) }).retryAfterSeconds, 30);
eq('a new code is allowed at 61 seconds', canResend({ lastSentAt: t0, at: at(61000) }).ok, true);
eq('a first request is always allowed', canResend({ at: t0 }).ok, true);
eq('the cooldown counts down', cooldownLeft(t0, at(59000)), 1);
eq('and bottoms out at zero', cooldownLeft(t0, at(90000)), 0);

/* ── verification ─────────────────────────────────────────────────────── */
eq('the right code verifies', verifyOtp({ given: '123456', expected: '123456', issuedAt: t0, at: at(60000) }).ok, true);
eq('a wrong code is refused', verifyOtp({ given: '123457', expected: '123456', issuedAt: t0, at: at(1000) }).ok, false);
eq(
  'a wrong code says so',
  verifyOtp({ given: '999999', expected: '123456', issuedAt: t0, at: at(1000) }).reason,
  'mismatch'
);
eq('an empty code is refused', verifyOtp({ given: '', expected: '123456', issuedAt: t0, at: at(1000) }).ok, false);
eq(
  'an EXPIRED code is refused even when correct',
  verifyOtp({ given: '123456', expected: '123456', issuedAt: t0, at: at(301000) }).reason,
  'expired'
);
eq('a code with no record is refused', verifyOtp({ given: '123456' }).reason, 'no-code');
check(
  'whitespace around a code is tolerated',
  verifyOtp({ given: ' 123456 ', expected: '123456', issuedAt: t0, at: at(1000) }).ok
);

/* ── the resend replaces the old code ─────────────────────────────────── */
const first = issueOtp({ generate: () => '111111', at: t0 });
const second = issueOtp({ generate: () => '222222', at: at(61000) });
eq(
  'the first code was valid',
  verifyOtp({ given: '111111', expected: first.code, issuedAt: first.issuedAt, at: at(1000) }).ok,
  true
);
eq(
  'after a resend the OLD code no longer verifies',
  verifyOtp({ given: '111111', expected: second.code, issuedAt: second.issuedAt, at: at(62000) }).ok,
  false
);
eq(
  'and the new one does',
  verifyOtp({ given: '222222', expected: second.code, issuedAt: second.issuedAt, at: at(62000) }).ok,
  true
);
check('the replacement carries its own expiry', second.expiresAt.getTime() === at(61000).getTime() + 300000);

const failed = fails.length;
console.log(`\n${pass}/${pass + failed} OTP-policy checks passed`);
if (failed) {
  fails.forEach((f) => console.log(`  FAIL ${f}`));
  process.exitCode = 1;
}
