import mongoose from 'mongoose';

const sellerPayoutSchema = new mongoose.Schema({
  seller: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Seller',
    required: true,
  },
  payoutNumber: {
    type: String,
    required: true,
    unique: true,
  },
  period: {
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
  },
  totalSales: {
    type: Number,
    required: true,
  },
  platformCommission: {
    type: Number,
    required: true,
  },
  // Delivery cost borne by the seller (Shiprocket bill or the platform's own
  // per-order fee). Shown on the statement so the net figure reconciles.
  deliveryCharges: {
    type: Number,
    default: 0,
  },
  netAmount: {
    type: Number,
    required: true,
  },
  /*
   * The lifecycle a seller's money moves through.
   *
   * `requested` is the seller asking for everything they have earned - they do
   * not type an amount; `approved` is the owner acknowledging it; `processing` is
   * the transfer in flight; `completed` is terminal and STAYS on the page, which
   * is the difference between a history and a queue that keeps rewriting itself.
   * `rejected` is terminal too.
   */
  status: {
    type: String,
    enum: ['requested', 'approved', 'processing', 'completed', 'rejected', 'pending', 'failed'],
    default: 'requested',
  },
  /* What was owed at the moment of the request, so a later sale cannot change
     what this payout was for. */
  requestedAmount: { type: Number, default: 0 },
  requestedAt: { type: Date },
  approvedAt: { type: Date },
  rejectedAt: { type: Date },
  rejectionReason: { type: String, default: '' },
  /* When this rank's payout becomes due; never more than 15 days out. */
  dueDate: { type: Date },
  rank: { type: String, default: 'new' },
  /* Who moved it and when, for the audit trail. */
  statusHistory: [
    {
      status: String,
      at: { type: Date, default: Date.now },
      by: String,
      note: String,
    },
  ],
  bankDetails: {
    accountNumber: { type: String, required: true },
    ifscCode: { type: String, required: true },
    accountHolderName: { type: String, required: true },
    bankName: { type: String, required: true },
  },
  razorpayTransferId: {
    type: String,
  },
  transactionId: {
    type: String,
  },
  processedAt: {
    type: Date,
  },
  completedAt: {
    type: Date,
  },
  failedAt: {
    type: Date,
  },
  failureReason: {
    type: String,
  },
  notes: {
    type: String,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

sellerPayoutSchema.index({ seller: 1, status: 1 });
/* The admin queue is read newest-first, filtered by status. */
sellerPayoutSchema.index({ status: 1, createdAt: -1 });
/* One open request per seller: this is what the rules check before accepting a
   second one, and it is enforced in the database as well as in code. */
sellerPayoutSchema.index(
  { seller: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['requested', 'approved', 'processing'] } } }
);
sellerPayoutSchema.index({ createdAt: -1 });

const SellerPayout = mongoose.model('SellerPayout', sellerPayoutSchema);

export default SellerPayout;
