#!/usr/bin/env node
/**
 * GST resolution: the fallback chain, and the taxonomy the console draws from.
 *
 * A rate that resolves to the wrong slab is money charged to the wrong person, so
 * every rung of the chain is asserted rather than trusted.
 */
import {
  resolveGst,
  DEFAULT_GST_PERCENT,
  subcategoriesFor,
  topCategories,
  GST_TAXONOMY,
} from '../services/brandGst.js';

let pass = 0;
const fails = [];
const check = (name, ok, detail = '') => (ok ? (pass += 1) : fails.push(`${name}${detail ? ` :: ${detail}` : ''}`));
const eq = (name, a, b) => check(name, a === b, `expected ${b}, got ${a}`);

const rules = [
  { brand: 'Ray-Ban', topCategory: 'eyewear', subCategory: 'sunglasses', gstPercent: 12 },
  { brand: 'Ray-Ban', gstPercent: 18 },
  { topCategory: 'contactlenses', gstPercent: 5 },
  { topCategory: 'accessories', subCategory: 'contact-lens-accessories', gstPercent: 18 },
  { brand: 'Vogue', topCategory: 'eyewear', gstPercent: 28, isActive: false },
];

/* ── the chain, most specific first ───────────────────────────────────── */
const exact = resolveGst({ brand: 'Ray-Ban', topCategory: 'eyewear', subCategory: 'sunglasses', rules });
eq('exact brand + category wins', exact.gstPercent, 12);
eq('and says where it came from', exact.source, 'brand-category');

const brandOnly = resolveGst({ brand: 'Ray-Ban', topCategory: 'eyewear', subCategory: 'eyeglasses', rules });
eq('a brand-wide rule covers the other subcategories', brandOnly.gstPercent, 18);
eq('and reports the brand rung', brandOnly.source, 'brand');

eq(
  'a category rule applies with no brand rule',
  resolveGst({ brand: 'Acuvue', topCategory: 'contactlenses', rules }).gstPercent,
  5
);
eq(
  'a category + subcategory rule applies',
  resolveGst({ topCategory: 'accessories', subCategory: 'contact-lens-accessories', rules }).gstPercent,
  18
);
eq('nothing matches, so the default applies', resolveGst({ brand: 'Nobody', rules }).gstPercent, DEFAULT_GST_PERCENT);
eq('the default is reported as the source', resolveGst({ rules }).source, 'default');

/* ── a disabled rule is invisible ─────────────────────────────────────── */
eq(
  'an inactive rule is ignored',
  resolveGst({ brand: 'Vogue', topCategory: 'eyewear', rules }).gstPercent,
  DEFAULT_GST_PERCENT
);

/* ── case and whitespace never decide a rate ──────────────────────────── */
eq('case does not matter', resolveGst({ brand: 'ray-ban', topCategory: 'EYEWEAR', rules }).gstPercent, 18);
eq('padding does not matter', resolveGst({ brand: ' Ray-Ban ', rules }).gstPercent, 18);

/* ── the taxonomy the dropdowns are built from ────────────────────────── */
eq('three top-level groups', topCategories().length, 3);
eq('eyewear has five subcategories', subcategoriesFor('eyewear').length, 5);
eq('contact lenses has one', subcategoriesFor('contactlenses').length, 1);
eq('accessories has two', subcategoriesFor('accessories').length, 2);
check('an unknown category offers nothing', subcategoriesFor('nonsense').length === 0);
check(
  'every group has a label',
  Object.values(GST_TAXONOMY).every((g) => typeof g.label === 'string' && g.label.length > 2)
);

const failed = fails.length;
console.log(`\n${pass}/${pass + failed} brand-GST checks passed`);
if (failed) {
  fails.forEach((f) => console.log(`  FAIL ${f}`));
  process.exitCode = 1;
}
