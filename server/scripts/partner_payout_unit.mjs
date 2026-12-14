#!/usr/bin/env node
/**
 * The delivery partner's payout rules.
 *
 * The daily allowance is the interesting part: it renews at IST midnight, not
 * UTC, so a partner in India gets a fresh allowance at the right moment and not
 * five and a half hours early.
 */
import {
  PARTNER_MIN_PAYOUT,
  PARTNER_MAX_PAYOUT,
  PARTNER_DAILY_REQUESTS,
  istDay,
  requestsToday,
  checkPartnerPayout,
  partnerLegEarning,
} from '../services/partnerPayoutRules.js';

let pass = 0;
const fails = [];
const check = (name, ok, detail = '') => (ok ? (pass += 1) : fails.push(`${name}${detail ? ` :: ${detail}` : ''}`));
const eq = (name, a, b) => check(name, a === b, `expected ${b}, got ${a}`);

/* ── the owner's numbers ──────────────────────────────────────────────── */
eq('minimum is 50', PARTNER_MIN_PAYOUT, 50);
eq('maximum is 5000', PARTNER_MAX_PAYOUT, 5000);
eq('two requests a day', PARTNER_DAILY_REQUESTS, 2);

/* ── the day is IST, not UTC ──────────────────────────────────────────── */
/* 2026-03-10T18:45Z is 00:15 IST on the 11th. */
eq('a late-UTC moment is already the next day in IST', istDay(new Date('2026-03-10T18:45:00Z')), '2026-03-11');
/* 2026-03-10T18:00Z is 23:30 IST on the 10th. */
eq('and just before that it is still the 10th', istDay(new Date('2026-03-10T18:00:00Z')), '2026-03-10');

const twoToday = [{ requestedAt: '2026-03-10T04:00:00Z' }, { requestedAt: '2026-03-10T10:00:00Z' }];
const at = new Date('2026-03-10T12:00:00Z');
eq('two requests earlier today count', requestsToday(twoToday, at), 2);

/* ── the cap ──────────────────────────────────────────────────────────── */
const capped = checkPartnerPayout({ amount: 500, earned: 2000, requests: twoToday, at });
check('a third request in a day is refused', !capped.ok && capped.reason === 'daily-limit', capped.reason);

const firstOfDay = checkPartnerPayout({ amount: 500, earned: 2000, requests: [], at });
check('the first request is allowed', firstOfDay.ok);
eq('and says one is used', firstOfDay.requestsUsedToday, 0);
eq('and one remains', firstOfDay.requestsRemainingToday, 2);

/* yesterday's requests do not count against today */
const yesterday = [{ requestedAt: '2026-03-09T10:00:00Z' }, { requestedAt: '2026-03-09T12:00:00Z' }];
check('the allowance renews daily', checkPartnerPayout({ amount: 500, earned: 2000, requests: yesterday, at }).ok);

/* ── the amount ───────────────────────────────────────────────────────── */
const okAmt = (amount, earned = 2000) => checkPartnerPayout({ amount, earned, requests: [], at }).ok;
check('50 is allowed', okAmt(50));
check('5000 is allowed', okAmt(5000, 9000));
check('49 is refused', !okAmt(49));
check('5001 is refused', !okAmt(5001, 9000));
check('zero is refused', !okAmt(0));
check('a negative is refused', !okAmt(-100));
check('NaN is refused', !okAmt(NaN));
check('a word is refused', !okAmt('lots'));
check('more than earned is refused', !okAmt(900, 400));
check('nothing earned is refused', !checkPartnerPayout({ amount: 100, earned: 0, requests: [], at }).ok);

/* ── the leg earning matches the seller's charge ──────────────────────── */
eq('3 km pays 50', partnerLegEarning({ distanceKm: 3 }).amount, 50);
eq('7 km pays 100', partnerLegEarning({ distanceKm: 7 }).amount, 100);
eq('9 km pays 150', partnerLegEarning({ distanceKm: 9 }).amount, 150);
eq('a short leg still pays one block', partnerLegEarning({ distanceKm: 0.4 }).amount, 50);
eq('zero distance still pays one block', partnerLegEarning({}).amount, 50);

const failed = fails.length;
console.log(`\n${pass}/${pass + failed} partner-payout checks passed`);
if (failed) {
  fails.forEach((f) => console.log(`  FAIL ${f}`));
  process.exitCode = 1;
}
