#!/usr/bin/env node
/**
 * The routing rules, and the distance they are built on.
 *
 * These decide which shop is offered an order and how long it has to answer, so
 * they are asserted rather than assumed. The haversine helper is checked against
 * known separations - a wrong earth radius or a swapped latitude would still
 * "work", and quietly offer orders to the wrong city.
 */
import {
  SELLER_RADIUS_KM,
  ORDER_ACCEPTANCE_TIMEOUT_MINUTES,
  MAX_CANDIDATE_SELLERS,
  haversineKm,
} from '../services/geo.js';

let pass = 0;
const fails = [];
const check = (name, ok, detail = '') => (ok ? (pass += 1) : fails.push(`${name}${detail ? ` :: ${detail}` : ''}`));
const near = (name, actual, expected, tolerance = 0.05) =>
  check(name, Math.abs(actual - expected) <= tolerance, `expected ~${expected}, got ${actual.toFixed(3)}`);

/* ── the owner's rules ────────────────────────────────────────────────── */
check('a seller must be within 3 km', SELLER_RADIUS_KM === 3, `got ${SELLER_RADIUS_KM}`);
check(
  'a seller has 30 minutes to accept',
  ORDER_ACCEPTANCE_TIMEOUT_MINUTES === 30,
  `got ${ORDER_ACCEPTANCE_TIMEOUT_MINUTES}`
);
check('at most 5 sellers are offered an order', MAX_CANDIDATE_SELLERS === 5, `got ${MAX_CANDIDATE_SELLERS}`);

/* ── the distance the radius is measured with ─────────────────────────── */
/* One degree of latitude is about 111.2 km anywhere on the globe. */
near('1 degree of latitude is ~111 km', haversineKm({ lat: 0, lng: 0 }, { lat: 1, lng: 0 }), 111.19);
/* Mumbai (19.0760, 72.8777) to Delhi (28.6139, 77.2090) is ~1153 km. */
near('Mumbai to Delhi', haversineKm({ lat: 19.076, lng: 72.8777 }, { lat: 28.6139, lng: 77.209 }), 1153, 12);
/* Two points 2 km apart must read as under the 3 km radius, and 4 km must not. */
const twoKm = haversineKm({ lat: 19.076, lng: 72.8777 }, { lat: 19.094, lng: 72.8777 }); // ~2 km north
check('a shop 2 km away is inside the radius', twoKm < SELLER_RADIUS_KM, `${twoKm.toFixed(2)} km`);
const fourKm = haversineKm({ lat: 19.076, lng: 72.8777 }, { lat: 19.112, lng: 72.8777 }); // ~4 km north
check('a shop 4 km away is outside the radius', fourKm > SELLER_RADIUS_KM, `${fourKm.toFixed(2)} km`);
check(
  'the same point is zero distance',
  haversineKm({ lat: 19.076, lng: 72.8777 }, { lat: 19.076, lng: 72.8777 }) === 0
);

const failed = fails.length;
console.log(`\n${pass}/${pass + failed} routing-rule checks passed`);
if (failed) {
  fails.forEach((f) => console.log(`  FAIL ${f}`));
  process.exitCode = 1;
}
