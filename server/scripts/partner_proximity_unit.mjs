#!/usr/bin/env node
/**
 * Partner eligibility: 2 km to the pickup, 10 km to the drop.
 *
 * The two limits are different on purpose and both are asserted, because
 * checking only one is how a rider in the next town gets offered a job.
 */
import {
  PARTNER_PICKUP_RADIUS_KM,
  MAX_DROP_DISTANCE_KM,
  isPartnerEligible,
  rankPartners,
} from '../services/partnerProximity.js';

let pass = 0;
const fails = [];
const check = (name, ok, detail = '') => (ok ? (pass += 1) : fails.push(`${name}${detail ? ` :: ${detail}` : ''}`));
const eq = (name, a, b) => check(name, a === b, `expected ${b}, got ${a}`);

eq('pickup radius is 2 km', PARTNER_PICKUP_RADIUS_KM, 2);
eq('drop limit is 10 km', MAX_DROP_DISTANCE_KM, 10);

/* Mumbai reference point; 0.009 deg of latitude is ~1 km. */
const pickup = { lat: 19.076, lng: 72.8777 };
const atKm = (km) => ({ lat: 19.076 + km * 0.008993, lng: 72.8777 });

check('a partner 1 km away is eligible', isPartnerEligible({ partner: atKm(1), pickup }).ok);
check('a partner 1.9 km away is eligible', isPartnerEligible({ partner: atKm(1.9), pickup }).ok);
check('a partner 3 km away is not', !isPartnerEligible({ partner: atKm(3), pickup }).ok);
eq(
  'and the reason is the pickup distance',
  isPartnerEligible({ partner: atKm(3), pickup }).reason,
  'too-far-from-pickup'
);

/* The drop is measured from the pickup, not from the partner. */
const nearPartner = atKm(0.5);
check('a 5 km drop is allowed', isPartnerEligible({ partner: nearPartner, pickup, drop: atKm(5) }).ok);
check('a 9 km drop is allowed', isPartnerEligible({ partner: nearPartner, pickup, drop: atKm(9) }).ok);
check('a 12 km drop is refused', !isPartnerEligible({ partner: nearPartner, pickup, drop: atKm(12) }).ok);
eq(
  'and the reason is the drop distance',
  isPartnerEligible({ partner: nearPartner, pickup, drop: atKm(12) }).reason,
  'drop-too-far'
);

check('missing coordinates are refused, not guessed', !isPartnerEligible({ pickup }).ok);
check('a missing pickup is refused', !isPartnerEligible({ partner: atKm(1) }).ok);
check(
  'a drop with no coordinates still judges the pickup',
  isPartnerEligible({ partner: atKm(1), pickup, drop: null }).ok
);

/* ── ranking ──────────────────────────────────────────────────────────── */
const partners = [
  { name: 'far', location: { coordinates: [72.8777, 19.076 + 3 * 0.008993] } },
  { name: 'near', location: { coordinates: [72.8777, 19.076 + 0.5 * 0.008993] } },
  { name: 'mid', location: { coordinates: [72.8777, 19.076 + 1.2 * 0.008993] } },
];
const ranked = rankPartners({ partners, pickup });
eq('the ineligible partner is dropped', ranked.length, 2);
eq('nearest first', ranked[0].partner.name, 'near');
eq('then the next', ranked[1].partner.name, 'mid');

const failed = fails.length;
console.log(`\n${pass}/${pass + failed} partner-proximity checks passed`);
if (failed) {
  fails.forEach((f) => console.log(`  FAIL ${f}`));
  process.exitCode = 1;
}
