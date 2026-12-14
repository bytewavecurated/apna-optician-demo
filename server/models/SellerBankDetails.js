import mongoose from 'mongoose';

/**
 * A seller's bank account, and whether the owner has checked it.
 *
 * One document per seller. It is deliberately NOT a field on the Seller record:
 * banking details change on their own schedule, carry their own verification
 * state, and should not be loaded on every product query.
 *
 * The account number is stored masked-plus-encrypted rather than in clear. An
 * operator needs the last four digits to confirm they are paying the right shop;
 * nobody needs the full number sitting in a database dump, and the payout itself
 * is made through Razorpay, which needs the details once, not on every read.
 */
const sellerBankDetailsSchema = new mongoose.Schema(
  {
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'Seller', required: true, unique: true, index: true },
    accountHolder: { type: String, required: true, trim: true },
    bankName: { type: String, required: true, trim: true },
    ifsc: { type: String, required: true, uppercase: true, trim: true },
    /* The last four digits, safe to show and to search on. */
    accountLast4: { type: String, required: true },
    /* The full number, encrypted at rest by the app layer. */
    accountNumberEnc: { type: String, required: true },
    /* A branch and city help an operator sanity-check an IFSC. */
    branch: { type: String, default: '' },

    status: {
      type: String,
      enum: ['draft', 'pending', 'verified', 'rejected'],
      default: 'pending',
      index: true,
    },
    submittedAt: { type: Date, default: Date.now },
    verifiedAt: { type: Date },
    rejectedAt: { type: Date },
    rejectionReason: { type: String, default: '' },
    reviewedBy: { type: String, default: '' },

    /* Newest-first review queue, the same shape as every other verification
       screen in the console. */
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

sellerBankDetailsSchema.index({ status: 1, submittedAt: -1 });

sellerBankDetailsSchema.pre('save', function touch() {
  this.updatedAt = new Date();
});

const SellerBankDetails = mongoose.model('SellerBankDetails', sellerBankDetailsSchema);

export default SellerBankDetails;
