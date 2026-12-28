/*
 * Which lens designs a seller offers, what they charge, and whether a seller
 * may be given a particular order. The one place this rule lives.
 */
import SellerStock from '../models/SellerStock.js';

export const LENS_DESIGNS = ['single-vision', 'bifocal', 'progressive', 'reading', 'computer'];

export const designOf = (value) => {
  const v = String(value || '').toLowerCase();
  return LENS_DESIGNS.find((d) => v.replace(/\s+/g, '-').startsWith(d)) || '';
};

/* Order lines that need a lens to be made. */
export const poweredLines = (order) =>
  (order?.items || []).filter((i) => i.lens && i.lens.kind === 'spectacle' && (i.lens.withPower || i.lens.lensType));

/* A row that has declared designs must include this one. Older rows that only
   switched "with power" on, without naming designs, are still accepted. */
export const stockSupplies = (stock, lens) => {
  if (!stock?.sellsWithPower) return false;
  const declared = stock.powerLensTypes || [];
  const wanted = designOf(lens?.lensType || lens?.lensPackage);
  return !declared.length || !wanted || declared.includes(wanted);
};

export async function sellerCanSupply(order, sellerId) {
  for (const line of poweredLines(order)) {
    const product = line.product?._id || line.product;
    const stock = await SellerStock.findOne({ seller: sellerId, product, isListed: true }).lean();
    if (!stockSupplies(stock, line.lens)) return false;
  }
  return true;
}

/* Everything any seller offers for a product, at the average of their prices. */
export async function lensOptionsFor(productId) {
  const rows = await SellerStock.find({
    product: productId,
    isListed: true,
    sellsWithPower: true,
    $or: [{ 'listing.brandLinked': { $ne: true } }, { 'listing.state': 'live' }],
  })
    .select('lensPrices')
    .lean();
  return LENS_DESIGNS.map((type) => {
    const prices = rows.map((r) => Number(r.lensPrices?.[type])).filter((n) => n > 0);
    if (!prices.length) return null;
    return { type, price: Math.round(prices.reduce((a, b) => a + b, 0) / prices.length), sellers: prices.length };
  }).filter(Boolean);
}
