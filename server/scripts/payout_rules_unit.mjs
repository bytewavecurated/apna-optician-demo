#!/usr/bin/env node
/**
 * Payout limits, ranks, status moves and bank-detail shape.
 *
 * These are the checks that stand between a forged request and money leaving the
 * business, so every one is asserted. The dangerous inputs - negative, zero, a
 * string, NaN, infinity, more than the balance - are tested explicitly rather
 * than assumed away.
 */
import {
  MIN_PAYOUT,
  MAX_PAYOUT,
  rankForSales,
  payoutDaysFor,
  dueDateFor,
  checkPayoutRequest,
  canTransition,
  validateBankDetails,
  canSell,
  canEditBankDetails,
} from '../services/payoutRules.js';

let pass = 0;
const fails = [];
const check = (name, ok, detail = '') => (ok ? (pass += 1) : fails.push(`${name}${detail ? ` :: ${detail}` : ''}`));
const eq = (name, a, b) => check(name, a === b, `expected ${b}, got ${a}`);

/* ── the limits the owner set ─────────────────────────────────────────── */
eq('minimum payout is 1000', MIN_PAYOUT, 1000);
eq('maximum payout is 100000', MAX_PAYOUT, 100000);

const ok = (amount, balance = 50000) => checkPayoutRequest({ amount, balance, verified: true }).ok;
check('1000 is allowed', ok(1000));
check('100000 is allowed', ok(100000, 200000));
check('999 is refused', !ok(999));
check('100001 is refused', !ok(100001, 200000));
check('zero is refused', !ok(0));
check('a negative amount is refused', !ok(-5000));
check('NaN is refused', !ok(NaN));
check('Infinity is refused', !ok(Infinity));
check('a numeric string is still checked', checkPayoutRequest({ amount: '2500', balance: 50000, verified: true }).ok);
check('a word is refused', !ok('lots'));
check('more than the balance is refused', !ok(5000, 4000));
check('an unverified seller is refused', !checkPayoutRequest({ amount: 5000, balance: 50000, verified: false }).ok);
check(
  'a second request while one is open is refused',
  !checkPayoutRequest({ amount: 5000, balance: 50000, verified: true, pendingRequest: true }).ok
);

/* ── ranks by sales volume, and the 15-day ceiling ────────────────────── */
eq('a new seller has no rank yet', rankForSales(0), 'new');
eq('10k of sales is bronze', rankForSales(10000), 'bronze');
eq('75k of sales is silver', rankForSales(75000), 'silver');
eq('2 lakh of sales is gold', rankForSales(200000), 'gold');
eq('5 lakh of sales is platinum', rankForSales(500000), 'platinum');
eq('platinum is paid in 3 days', payoutDaysFor('platinum'), 3);
eq('a new seller waits the full 15', payoutDaysFor('new'), 15);
eq('an unknown rank still waits 15', payoutDaysFor('made-up'), 15);
check(
  'no rank exceeds 15 days',
  ['platinum', 'gold', 'silver', 'bronze', 'new', undefined].every((r) => payoutDaysFor(r) <= 15)
);
const due = dueDateFor('gold', new Date('2026-01-01T00:00:00Z'));
eq('gold is due five days after the request', due.toISOString().slice(0, 10), '2026-01-06');

/* ── status moves: completed is terminal ──────────────────────────────── */
check('requested can be approved', canTransition('requested', 'approved'));
check('requested can be rejected', canTransition('requested', 'rejected'));
check('processing can complete', canTransition('processing', 'completed'));
check('a completed payout cannot move again', !canTransition('completed', 'requested'));
check('a rejected payout cannot be revived', !canTransition('rejected', 'approved'));
check('requested cannot jump straight to completed', !canTransition('requested', 'completed'));

/* ── bank details ─────────────────────────────────────────────────────── */
check(
  'a valid IFSC and account pass',
  validateBankDetails({
    accountNumber: '123456789012',
    ifsc: 'HDFC0001234',
    accountHolder: 'Ray Ban',
    bankName: 'HDFC',
  }).ok
);
check(
  'spaces in the account number are tolerated',
  validateBankDetails({
    accountNumber: '1234 5678 9012',
    ifsc: 'hdfc0001234',
    accountHolder: 'Ray Ban',
    bankName: 'HDFC',
  }).ok
);
/* Nine digits is a real Indian account length at some banks, so the floor is
   eight: shorter than that is a typo, not an account. */
check(
  'a 9-digit account is accepted',
  validateBankDetails({ accountNumber: '123456789', ifsc: 'HDFC0001234', accountHolder: 'Ray Ban', bankName: 'HDFC' })
    .ok
);
check(
  'an 8-digit account is refused',
  !validateBankDetails({ accountNumber: '12345678', ifsc: 'HDFC0001234', accountHolder: 'Ray Ban', bankName: 'HDFC' })
    .ok
);
check(
  'an IFSC without the zero is refused',
  !validateBankDetails({
    accountNumber: '123456789012',
    ifsc: 'HDFC1001234',
    accountHolder: 'Ray Ban',
    bankName: 'HDFC',
  }).ok
);
check(
  'a short holder name is refused',
  !validateBankDetails({ accountNumber: '123456789012', ifsc: 'HDFC0001234', accountHolder: 'AB', bankName: 'HDFC' }).ok
);

/* ── verification gates selling and bank edits ────────────────────────── */
check('an unverified seller cannot sell', !canSell({ verificationStatus: 'pending' }));
check('a verified seller can sell', canSell({ verificationStatus: 'verified' }));
check('an unverified seller cannot edit bank details', !canEditBankDetails({ verificationStatus: 'draft' }));

const failed = fails.length;
console.log(`\n${pass}/${pass + failed} payout-rule checks passed`);
if (failed) {
  fails.forEach((f) => console.log(`  FAIL ${f}`));
  process.exitCode = 1;
}
