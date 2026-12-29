/**
 * THE LENS PRICE, server-side — the GO-LIVE brief's P0:
 * "Make orders carry lens power, lens package and lens price."
 *
 * The configurator lives in the browser as a catalogue (type base price ×
 * material multiplier + coating). Until now nothing on the server repeated
 * that arithmetic: the created ORDER took its line price from the frame alone
 * (`routes/order.js`), the lens choice itself was never copied from the cart
 * line (which empties at checkout!), and the seller received a paid frame
 * order with no power, no package, and no money attached to either. A
 * progressive lens ₹2,499×1.6+1,499 was booked as a plain frame purchase.
 *
 * So this module is the SERVER mirror of the client's `LENS_TYPES /
 * LENS_MATERIALS / LENS_COATINGS` (client/src/pages/LensConfiguration.js),
 * deliberately kept as plain numbers the e2e can assert, with one honest
 * difference: unknown values price to ZERO rather than guessing a number —
 * the old silent omission was cheaper than an open refusal, and refused
 * arithmetic at the checkout screen is a worse experience than a plain
 * "lens included in quoted total", but neither is worse than billing a
 * progressive at single-vision price with nobody knowing. The order snapshot
 * records whatever type string arrived, so a zero-priced unknown is visible
 * in the fulfilment data rather than hidden.
 */

const LENS_TYPES = {
  'single-vision': 499,
  bifocal: 1299,
  progressive: 2499,
  reading: 399,
  computer: 899,
};

/** Materials multiply the type's base price (thinness is physics, and physics costs). */
const MATERIAL_MULTIPLIER = {
  cr39: 1,
  polycarbonate: 1.3,
  'high-index-1.67': 1.6,
  'high-index-1.74': 2,
  trivex: 1.5,
  glass: 1.2,
};

const COATING_PRICE = {
  standard: 0,
  'anti-reflective': 599,
  'blue-cut': 799,
  photochromic: 1499,
  polarized: 1199,
  'uv-protection': 399,
};

/** Label fallbacks: configurator versions before value-slugs and admin-typed data. */
const byLabel = {
  'Single Vision': LENS_TYPES['single-vision'],
  Bifocal: LENS_TYPES.bifocal,
  Progressive: LENS_TYPES.progressive,
  Reading: LENS_TYPES.reading,
  'Computer / Digital': LENS_TYPES.computer,
  'Anti-Reflective': COATING_PRICE['anti-reflective'],
  'Blue Cut': COATING_PRICE['blue-cut'],
  Photochromic: COATING_PRICE.photochromic,
  Polarized: COATING_PRICE.polarized,
  'UV Protection': COATING_PRICE['uv-protection'],
  Standard: 0,
};

const typeBase = (v) => LENS_TYPES[String(v || '').toLowerCase()] ?? byLabel[v] ?? 0;
const materialMult = (v) => {
  const k = String(v || '').toLowerCase();
  return MATERIAL_MULTIPLIER[k] ?? (parseFloat(String(v).match(/1\.\d+/)) || 1);
};
const coatingAdd = (v) => {
  const k = String(v || '').toLowerCase();
  return COATING_PRICE[k] ?? (v && byLabel[v] !== undefined ? byLabel[v] : 0);
};

/**
 * Rupees-per-unit for the chosen configuration, on top of the frame line.
 * Contact lenses price zero HERE (their power IS the purchased SKU — the
 * catalogue row already carries it); spectacle upgrades price by the table.
 */
export const lensUnitPrice = (cfg) => {
  if (!cfg || !cfg.kind || cfg.kind !== 'spectacle') return 0;
  if (cfg.withPower === false || (!cfg.lensType && !cfg.lensPackage && !cfg.coating)) return 0;
  /*
   * Field contract with routes/cart.js `add-lens` (the ONLY writer of these
   * cart lines): `lensType` is the design (single-vision/bifocal/progressive…)
   * and `lensPackage` holds the MATERIAL slug (cr39/polycarbonate/high-index…
   * — the configurator's `material` value lands there). Older/free-form rows
   * sometimes put the design in lensPackage, so the base lookup tries both;
   * the multiplier reads the package first with the legacy `material` fallback.
   */
  const base = typeBase(cfg.lensType) || typeBase(cfg.lensPackage);
  const mult = materialMult(cfg.lensPackage || cfg.material || 'cr39');
  const coat = coatingAdd(cfg.coating || cfg.lensCoating);
  // A configured power costs at least the base lens; plano picks add coatings only.
  return base > 0 ? Math.round(base * mult) + coat : coat;
};

/** The immutable fulfilment record copied onto the order line. */
export const lensSnapshot = (cfg) => {
  if (!cfg) return null;
  const src = cfg && typeof cfg.toObject === 'function' ? cfg.toObject() : cfg;
  if (!src || (!src.lensType && !src.lensPackage && !src.coating && !src.power && !src.sphereRight)) return null;
  const unit = lensUnitPrice(src);
  return {
    kind: src.kind === 'contact-lens' ? 'contact-lens' : 'spectacle',
    powerType: src.powerType || '',
    withPower: Boolean(src.withPower),
    lensType: src.lensType || '',
    lensPackage: src.lensPackage || src.lensType || '',
    coating: src.coating || src.lensCoating || '',
    spheres: {
      left: String(src.sphereLeft || src.power?.left?.sphere || ''),
      right: String(src.sphereRight || src.power?.right?.sphere || ''),
    },
    cyls: {
      left: String(src.cylLeft || src.power?.left?.cylinder || ''),
      right: String(src.cylRight || src.power?.right?.cylinder || ''),
    },
    axes: {
      left: String(src.axisLeft || src.power?.left?.axis || ''),
      right: String(src.axisRight || src.power?.right?.axis || ''),
    },
    adds: {
      left: String(src.addLeft || src.power?.left?.addition || ''),
      right: String(src.addRight || src.power?.right?.addition || ''),
    },
    power: src.power && typeof src.power === 'object' ? src.power : null,
    lensesPerBox: src.lensesPerBox || undefined,
    prescriptionMethod: src.prescriptionMethod || '',
    unitPrice: unit,
  };
};

export const describeLens = (lens) =>
  lens
    ? [lens.lensType || lens.lensPackage, lens.coating && lens.coating !== 'standard' ? lens.coating : '']
        .filter(Boolean)
        .join(' / ')
    : '';

/* The same material and coating charges on top of a seller's own design price. */
export const lensPriceWithBase = (cfg, base) => {
  const coat = coatingAdd(cfg.coating || cfg.lensCoating);
  return Math.round(base * materialMult(cfg.lensPackage || cfg.material || 'cr39')) + coat;
};
