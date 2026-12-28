import mongoose from 'mongoose';
import { installCodes } from '../services/entityIds.js';
import bcrypt from 'bcryptjs';

const deliveryPartnerSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    phone: { type: String, required: true },
    deliveryPartnerId: { type: String, unique: true },
    vehicleType: {
      type: String,
      enum: ['bike', 'car', 'van', 'truck'],
      required: true,
    },
    vehicleNumber: { type: String, required: true },
    licenseNumber: { type: String, required: true },
    aadharNumber: { type: String, required: true },
    panNumber: { type: String, required: true },
    bankDetails: {
      accountNumber: { type: String, required: true },
      ifscCode: { type: String, required: true },
      bankName: { type: String, required: true },
      branchName: { type: String, required: true },
    },
    currentLocation: {
      latitude: Number,
      longitude: Number,
      updatedAt: Date,
    },
    /*
     * The partner's own switch on the dashboard's "Location sharing" card.
     * services/deliveryPartner.js has always reported `locationSharing` and the
     * client renders a card from it, but no such path existed on this schema, so
     * mongoose dropped it on read and on write: the card could never show
     * "Enabled", and pressing Enable re-showed "Enable" on the next load. Declared
     * here so the UI reflects a real stored choice.
     */
    locationSharing: { type: Boolean, default: false },
    isAvailable: {
      type: Boolean,
      default: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isBanned: {
      type: Boolean,
      default: false,
    },
    banReason: { type: String, default: '' },
    bannedAt: { type: Date },
    bannedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    totalDeliveries: { type: Number, default: 0 },
    totalEarnings: { type: Number, default: 0 },
    pendingEarnings: { type: Number, default: 0 },
    rating: { type: Number, default: 0, min: 0, max: 5 },
    totalRatings: { type: Number, default: 0 },
    lastLoginAt: { type: Date },
    loginOtp: { type: String },
    /* When the last code was sent, so a resend can be rate-limited per person. */
    loginOtpSentAt: { type: Date },
    loginOtpExpiry: { type: Date },
    failedLoginAttempts: { type: Number, default: 0 },
    lockUntil: { type: Date },
    currentOrder: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
    },
    /*
     * How the partner came by the run: the ranking, an explicit admin choice, a
     * seller handing off, or the partner answering an offer themselves. Kept
     * distinct so the working-partners table can tell whether the cascade is
     * working or admins are assigning everything by hand.
     */
    assignedBy: {
      type: String,
      enum: ['auto', 'admin', 'seller', 'partner_accepted', 'recommended'],
      default: 'auto',
    },
    // Withdrawals: one per day, flat ₹3 platform fee per started ₹50 slab.
    lastWithdrawalAt: { type: Date, default: null },
    totalWithdrawn: { type: Number, default: 0 },
    totalPlatformFees: { type: Number, default: 0 },
    withdrawals: [
      {
        amount: { type: Number, required: true },
        platformFee: { type: Number, required: true },
        netPaid: { type: Number, required: true },
        payoutId: { type: String, default: '' },
        approvedAt: { type: Date, default: null },
        /*
         * 'processed' means money actually left the platform, and it is only ever
         * written when a gateway accepted the payout or an admin marked it settled.
         * The old default of 'processed' meant a withdrawal was counted as paid the
         * moment it was requested, which is how a partner's ledger came to show
         * receipts for transfers nobody had made.
         */
        status: {
          type: String,
          enum: ['awaiting_settlement', 'processed', 'failed'],
          default: 'awaiting_settlement',
        },
        at: { type: Date, default: Date.now },
        settledAt: { type: Date, default: null },
        settlementNote: { type: String, default: '' },
      },
    ],
  },
  {
    timestamps: true,
  }
);

// Generate unique delivery partner ID
// Hash password before saving
deliveryPartnerSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 10);
});

// Compare password method
deliveryPartnerSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

// Remove sensitive data when converting to JSON
deliveryPartnerSchema.methods.toJSON = function () {
  const obj = this.toObject();
  delete obj.password;
  delete obj.loginOtp;
  delete obj.loginOtpExpiry;
  return obj;
};
installCodes(deliveryPartnerSchema, 'partner', 'DeliveryPartner');

const DeliveryPartner = mongoose.model('DeliveryPartner', deliveryPartnerSchema);

export default DeliveryPartner;
