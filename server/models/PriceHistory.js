import mongoose from 'mongoose';

/**
 * Every price a customer could have seen, when it was true.
 *
 * WHY THIS EXISTS (CPEDR amendments, effective 1 January 2027): a discount
 * must display the LOWEST price of that product in the preceding 30 days —
 * "MRP ₹9,999, today ₹4,999, lowest in 30 days ₹4,499" is now law, and the
 * only way to answer that question at checkout time is to have been RECORDING
 * answers beforehand. A store that starts logging the week before launch can
 * never show an honest 30-day figure for its first month. So: written
 * alongside the product save it came from, appended forever (small rows),
 * read by product detail and the discount badge.
 *
 * Rows record `effectivePrice` = what the storefront would show (sale price if
 * set, else list price). Variant-level dips are NOT tracked here (products
 * carry the public sticker); if variant pricing ever becomes visible on
 * listings, this gains a variant field rather than a new table.
 */
const priceHistorySchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
    price: { type: Number, required: true, min: 0 },
    at: { type: Date, default: Date.now, index: true },
    // 'save' | 'update' - which write path recorded it; debugging aid, nothing reads it
    via: { type: String, default: 'save' },
  },
  { versionKey: false }
);

// keep: latest row per product is written on EVERY effective-price change;
// pruning is a monthly op (2 years of history ≈ 700 rows per SKU per change,
// far below any cap concern; no auto-expiry yet, honest over clever).
priceHistorySchema.index({ product: 1, at: -1 });

const PriceHistory = mongoose.models.PriceHistory || mongoose.model('PriceHistory', priceHistorySchema);

/** Lowest customer-facing price within the window, or null when nothing is known yet. */
PriceHistory.lowestFor = async function lowestFor(productId, days = 30) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const row = await this.findOne({ product: productId, at: { $gte: since } })
    .sort({ price: 1 })
    .lean();
  return row ? row.price : null;
};

export default PriceHistory;
