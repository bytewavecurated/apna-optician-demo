#!/usr/bin/env node
/**
 * Cash on delivery: the remittance, the code, and the gate on completing a ride.
 *
 * The dangerous cases are asserted rather than trusted: a partner owing more than
 * they collected, a partner owed money on a cheap long ride, a wrong code, an
 * expired one, and a COD ride where the cash has not been remitted yet.
 */
import {
  codCollectable,
  partnerRemittance,
  generateDeliveryCode,
  codeMatches,
  codeExpired,
  canCompleteRide,
  DELIVERY_CODE_LENGTH,
} from '../services/codReconciliation.js';

let pass = 0;
const fails = [];
const check = (name, ok, detail = '') => (ok ? (pass += 1) : fails.push(`${name}${detail ? ` :: ${detail}` : ''}`));
const eq = (name, a, b) => check(name, a === b, `expected ${b}, got ${a}`);

/* ── what the customer owes ───────────────────────────────────────────── */
eq('the collectable is the grand total', codCollectable({ grandTotal: 1447.6 }), 1447.6);
check(
  'a zero total throws',
  (() => {
    try {
      codCollectable({ grandTotal: 0 });
      return false;
    } catch {
      return true;
    }
  })()
);
check(
  'a negative total throws',
  (() => {
    try {
      codCollectable({ grandTotal: -5 });
      return false;
    } catch {
      return true;
    }
  })()
);

/* ── what the partner remits ──────────────────────────────────────────── */
const normal = partnerRemittance({ cashCollected: 1447.6, partnerEarning: 100 });
eq('the partner keeps their ride', normal.partnerEarning, 100);
eq('and owes the rest', normal.partnerOwesPlatform, 1347.6);
eq('nothing is owed to them', normal.platformOwesPartner, 0);

/* A cheap order over a long ride: the partner earned more than the cash. */
const shortfall = partnerRemittance({ cashCollected: 60, partnerEarning: 100 });
eq('they owe nothing', shortfall.partnerOwesPlatform, 0);
eq('the platform owes them the difference', shortfall.platformOwesPartner, 40);

const exact = partnerRemittance({ cashCollected: 100, partnerEarning: 100 });
check('an exact match balances', exact.balanced);
eq('with nothing owed either way', exact.partnerOwesPlatform + exact.platformOwesPartner, 0);

/* ── the delivery code ────────────────────────────────────────────────── */
const code = generateDeliveryCode();
eq('the code is four digits', code.length, 4);
check('it is numeric', /^\d{4}$/.test(code));
eq('the default length is four', DELIVERY_CODE_LENGTH, 4);
check(
  'a thousand codes are not all the same',
  new Set(Array.from({ length: 200 }, () => generateDeliveryCode())).size > 1
);

check('the right code matches', codeMatches('1234', '1234'));
check('a wrong code does not', !codeMatches('1235', '1234'));
check('a short code does not', !codeMatches('123', '1234'));
check('an empty code does not', !codeMatches('', '1234'));
check('a null code does not', !codeMatches(null, '1234'));

/* ── expiry ───────────────────────────────────────────────────────────── */
const fresh = new Date();
check('a fresh code is valid', !codeExpired(fresh, fresh));
check('a code with no issue date is treated as expired', codeExpired(null));
check('a four-day-old code has expired', codeExpired(new Date(Date.now() - 4 * 24 * 3600 * 1000)));

/* ── closing the ride ─────────────────────────────────────────────────── */
const base = {
  paymentMethod: 'cod',
  givenCode: '1234',
  expectedCode: '1234',
  codeIssuedAt: fresh,
  wrongAttempts: 0,
  remitted: true,
};
check('a correct code with cash remitted closes', canCompleteRide(base).ok);
check('a wrong code does not', !canCompleteRide({ ...base, givenCode: '9999' }).ok);
check(
  'the wrong-code refusal names the code',
  canCompleteRide({ ...base, givenCode: '9999' }).reason === 'code-mismatch'
);
check('a COD ride cannot close before the cash is remitted', !canCompleteRide({ ...base, remitted: false }).ok);
check('and says so', canCompleteRide({ ...base, remitted: false }).reason === 'cash-not-remitted');
check(
  'a prepaid ride does not need a remittance',
  canCompleteRide({ ...base, paymentMethod: 'online', remitted: false }).ok
);
check('five wrong tries burn the code', !canCompleteRide({ ...base, wrongAttempts: 5 }).ok);
check(
  'an expired code cannot close a ride',
  !canCompleteRide({ ...base, codeIssuedAt: new Date(Date.now() - 5 * 24 * 3600 * 1000) }).ok
);
check('an order with no code on record cannot close', !canCompleteRide({ ...base, expectedCode: null }).ok);

const failed = fails.length;
console.log(`\n${pass}/${pass + failed} COD reconciliation checks passed`);
if (failed) {
  fails.forEach((f) => console.log(`  FAIL ${f}`));
  process.exitCode = 1;
}
