import mongoose from 'mongoose';

/**
 * A GST rate, set against a brand and a category from the console.
 *
 * One row is one rule. An empty `subCategory` means "every subcategory of this
 * top category"; an empty `brand` means "every brand in this category". The
 * resolution order lives in services/brandGst.js so the same chain is used by the
 * listing screen, the admin page and the tests.
 */
const brandGstSchema = new mongoose.Schema(
  {
    /* 'eyewear' | 'contactlenses' | 'accessories' - see GST_TAXONOMY. */
    topCategory: { type: String, default: '', lowercase: true, trim: true, index: true },
    /* 'sunglasses', 'contact-lens-accessories', … empty = all of the above. */
    subCategory: { type: String, default: '', lowercase: true, trim: true, index: true },
    /* Empty = every brand in this category. */
    brand: { type: String, default: '', trim: true, index: true },

    gstPercent: { type: Number, required: true, min: 0, max: 28 },
    isActive: { type: Boolean, default: true, index: true },

    updatedBy: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

/* One live rule per (category, subcategory, brand) combination - a second one
   would make the resolved rate depend on row order. */
brandGstSchema.index({ topCategory: 1, subCategory: 1, brand: 1 }, { unique: true });

brandGstSchema.pre('save', function touch() {
  this.updatedAt = new Date();
});

export default mongoose.model('BrandGst', brandGstSchema);
