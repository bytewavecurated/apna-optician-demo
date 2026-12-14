/**
 * GST, resolved by brand rather than typed by the seller.
 *
 * The owner's rule: rates are set once, in the console, against a brand - not
 * re-entered by every shop for every product. The taxonomy is three levels
 * because that is how the catalogue is actually browsed:
 *
 *   Eyewear        → eyeglasses / sunglasses / reading / sports / kids → brand
 *   Contact lenses → brand
 *   Lens accessories → eyewear-related / contact-lens-related → brand
 *
 * Resolution walks from the most specific rule to the least, so an operator can
 * set one rate for a brand across everything and override a single category when
 * the tax treatment differs. It never guesses silently: what it matched is
 * returned alongside the rate, so a listing can show where its GST came from.
 */

/** The default when nothing matches. 18% is the standard slab for eyewear. */
export const DEFAULT_GST_PERCENT = Number(process.env.DEFAULT_GST_PERCENT) || 18;

/** The taxonomy the console's cascading dropdowns are built from. */
export const GST_TAXONOMY = Object.freeze({
  eyewear: {
    label: 'Eyewear',
    subcategories: {
      eyeglasses: 'Eyeglasses',
      sunglasses: 'Sunglasses',
      readingglasses: 'Reading glasses',
      sportseyewear: 'Sports eyewear',
      kids: 'Kids',
    },
  },
  contactlenses: { label: 'Contact lenses', subcategories: { contactlenses: 'Contact lenses' } },
  accessories: {
    label: 'Lens related accessories',
    subcategories: {
      'eyewear-accessories': 'Eyewear accessories',
      'contact-lens-accessories': 'Contact lens accessories',
    },
  },
});

const norm = (v) =>
  String(v ?? '')
    .trim()
    .toLowerCase();

/**
 * Pick the rate for a product, given the rules the operator has set.
 *
 * `rules` is the BrandGst collection as plain objects. The chain is:
 *   1. brand + top category + sub category   (exact)
 *   2. brand + top category                  (all sunglasses of this brand)
 *   3. brand                                 (this brand, anywhere)
 *   4. top category + sub category           (no brand set for this type)
 *   5. top category                          (no brand, no subcategory)
 *   6. DEFAULT_GST_PERCENT
 *
 * Pure on purpose: no database here, so the chain can be tested without one.
 */
export const resolveGst = ({ brand, topCategory, subCategory, rules = [] } = {}) => {
  const b = norm(brand);
  const top = norm(topCategory);
  const sub = norm(subCategory);

  const live = (rules || []).filter((r) => r && r.isActive !== false && Number.isFinite(Number(r.gstPercent)));

  const match = (predicate, source) => {
    const hit = live.find(predicate);
    return hit ? { gstPercent: Number(hit.gstPercent), source, rule: hit } : null;
  };

  return (
    match((r) => norm(r.brand) === b && norm(r.topCategory) === top && norm(r.subCategory) === sub, 'brand-category') ||
    match((r) => norm(r.brand) === b && norm(r.topCategory) === top && !r.subCategory, 'brand-top-category') ||
    match((r) => norm(r.brand) === b && !r.topCategory && !r.subCategory, 'brand') ||
    match((r) => !r.brand && norm(r.topCategory) === top && norm(r.subCategory) === sub, 'category') ||
    match((r) => !r.brand && norm(r.topCategory) === top && !r.subCategory, 'top-category') || {
      gstPercent: DEFAULT_GST_PERCENT,
      source: 'default',
      rule: null,
    }
  );
};

/** The brands the console offers under a subcategory, for the third dropdown. */
export const subcategoriesFor = (topCategory) =>
  Object.entries(GST_TAXONOMY[norm(topCategory)]?.subcategories || {}).map(([key, label]) => ({ key, label }));

export const topCategories = () => Object.entries(GST_TAXONOMY).map(([key, v]) => ({ key, label: v.label }));
