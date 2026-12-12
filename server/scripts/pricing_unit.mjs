#!/usr/bin/env node
/**
 * The money rules, checked at their boundaries.
 *
 * These are the numbers an operator will argue about on a support call, so each
 * one is asserted rather than trusted: the block rounding, the minimum charge for
 * a short leg, GST sitting on top of the seller's charges, and the margin between
 * what the seller is charged for delivery and what the partner is paid.
 */
import {
  RATES,
  deliveryBlocks,
  sellerCharges,
  customerCharges,
  listingPrice,
  orderTotal,
  partnerPay,
  platformMargin,
} from '../services/pricing.js';

let pass = 0;
const fails = [];
const check = (name, ok, detail = '') => {
  if (ok) pass += 1;
  else fails.push(`${name}${detail ? ` :: ${detail}` : ''}`);
};
const eq = (name, actual, expected) => check(name, actual === expected, `expected ${expected}, got ${actual}`);

/* ── blocks ───────────────────────────────────────────────────────────── */
eq('3 km is one block', deliveryBlocks(3), 1);
eq('3.01 km is one block (floor)', deliveryBlocks(3.01), 1);
eq('6 km is two blocks', deliveryBlocks(6), 2);
eq('7 km is two blocks - the operator example', deliveryBlocks(7), 2);
eq('9 km is three blocks', deliveryBlocks(9), 3);
eq('500 m still costs one block', deliveryBlocks(0.5), 1);
eq('zero distance is one block', deliveryBlocks(0), 1);
eq('a missing distance is one block', deliveryBlocks(undefined), 1);

/* ── seller charges ───────────────────────────────────────────────────── */
const s3 = sellerCharges({ distanceKm: 3 });
eq('seller pickup is the flat 50', s3.pickup, 50);
eq('seller delivery at 3 km is 60', s3.delivery, 60);
eq('seller platform fee is 30', s3.platformFee, 30);
eq('seller misc is 50', s3.misc, 50);
eq('seller total at 3 km', s3.total, 190);
eq('seller total at 7 km (two blocks)', sellerCharges({ distanceKm: 7 }).total, 250);

/* ── customer charges ─────────────────────────────────────────────────── */
const c1 = customerCharges({ quantity: 1 });
eq('customer platform is 10', c1.platform, 10);
eq('customer delivery is 50', c1.delivery, 50);
eq('customer misc is 7', c1.misc, 7);
eq('customer total for one item', c1.total, 67);
eq('customer platform scales with quantity', customerCharges({ quantity: 3 }).platform, 30);

/* ── listing price ────────────────────────────────────────────────────── */
const plain = listingPrice({ basePrice: 1000, gstPercent: 18, distanceKm: 3 });
eq('listing taxable = base + pickup + delivery', plain.taxable, 1110);
eq('listing gst is 18% of the taxable amount', plain.gst, 199.8);
eq('listing selling price includes gst', plain.sellingPrice, 1309.8);

const noGst = listingPrice({ basePrice: 1000, gstPercent: 0, distanceKm: 0 });
eq('no gst, one block: 1000 + 50 + 60', noGst.sellingPrice, 1110);

/* ── order total ──────────────────────────────────────────────────────── */
const order = orderTotal({ basePrice: 1000, gstPercent: 18, distanceKm: 3, quantity: 2 });
eq('order items total is the listing times quantity', order.itemsTotal, 2619.6);
eq('order grand total adds the customer charges', order.grandTotal, 2696.6);

/* ── partner pay and margin ───────────────────────────────────────────── */
eq('partner gets 50 for one block', partnerPay({ distanceKm: 3 }).amount, 50);
eq('partner gets 100 for two blocks', partnerPay({ distanceKm: 7 }).amount, 100);
eq('partner gets 150 for three blocks', partnerPay({ distanceKm: 9 }).amount, 150);

const m3 = platformMargin({ distanceKm: 3 });
eq('block margin is 10 per block', m3.blockMargin, 10);
eq(
  'margin: seller 30 + 50, customer 10 + 7',
  m3.sellerPlatformFee + m3.sellerMisc + m3.customerPlatform + m3.customerMisc,
  97
);
eq('total margin at 3 km', m3.total, 207);
/*
 * The whole point of asserting this: a 9 km order is not a loss. The partner's
 * pay comes out of the seller's delivery charge, which leaves a 30 rupee block
 * margin; the customer's own 50 delivery charge is a separate payment and must
 * not be used to pay the partner a second time.
 */
const m9 = platformMargin({ distanceKm: 9 });
eq('block margin at 9 km is 30', m9.blockMargin, 30);
eq('total margin at 9 km', m9.total, 227);
check('a long leg is profitable', m9.total > m3.total, `${m9.total} vs ${m3.total}`);

/* ── the rules themselves are the constants, not magic numbers ────────── */
eq('block size is 3 km', RATES.blockKm, 3);
eq('seller pays 60 per block', RATES.sellerDeliveryPerBlock, 60);
eq('partner is paid 50 per block', RATES.partnerPerBlock, 50);

/* ── a bad base price is refused, not coerced ─────────────────────────── */
let threw = false;
try {
  listingPrice({ basePrice: -1 });
} catch {
  threw = true;
}
check('a negative base price throws', threw);

const failed = fails.length;
console.log(`\n${pass}/${pass + failed} pricing checks passed`);
if (failed) {
  fails.forEach((f) => console.log(`  FAIL ${f}`));
  process.exitCode = 1;
}
