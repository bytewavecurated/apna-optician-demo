import mongoose from 'mongoose';
import { installCodes } from '../services/entityIds.js';
import bcrypt from 'bcryptjs';

const bankAccountSchema = new mongoose.Schema({
  accountNumber: { type: String, required: true },
  ifscCode: { type: String, required: true },
  // Payouts cannot be settled without the name on the account, so the
  // SellerPayout record requires it; it was previously never captured.
  accountHolderName: { type: String, default: '' },
  bankName: { type: String, required: true },
  branchName: { type: String, required: true },
});

const sellerSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Name is required'], trim: true },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
    },
    phone: {
      type: String,
      required: [true, 'Phone is required'],
      unique: true,
      trim: true,
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [6, 'Password must be at least 6 characters'],
    },
    gstNumber: {
      type: String,
      required: [true, 'GST number is required'],
      uppercase: true,
      match: [/^\d{2}[A-Z]{5}\d{4}[A-Z]{1}\d{1}[A-Z]{1}[A-Z\d]{1}$/, 'Invalid GST number format'],
    },
    aadharNumber: {
      type: String,
      required: [true, 'Aadhar number is required'],
      match: [/^\d{12}$/, 'Aadhar must be 12 digits'],
    },
    panNumber: {
      type: String,
      required: [true, 'PAN number is required'],
      uppercase: true,
      match: [/^[A-Z]{5}\d{4}[A-Z]{1}$/, 'Invalid PAN format'],
    },
    bankAccount: {
      type: bankAccountSchema,
      required: [true, 'Bank account details are required'],
    },
    storeName: { type: String, required: [true, 'Store name is required'], trim: true },
    storeDescription: { type: String, default: '' },
    storeLogo: { type: String, default: '' },
    storeBanner: { type: String, default: '' },
    isVerified: { type: Boolean, default: false },
    /*
     * The account's own verification state, separate from `isVerified`.
     *
     * `isVerified` predates this and is a plain boolean; the flow needs to know
     * whether an application is pending, rejected, or never submitted, because
     * those show the seller a different sentence and an admin a different queue.
     * `isVerified` is kept in step for every existing reader.
     */
    verificationStatus: {
      type: String,
      enum: ['draft', 'pending', 'verified', 'rejected'],
      default: 'draft',
      index: true,
    },
    verificationNote: { type: String, default: '' },
    verificationSubmittedAt: { type: Date },
    verificationDecidedAt: { type: Date },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    verifiedAt: { type: Date },
    isOnline: { type: Boolean, default: false },
    lastLoginAt: { type: Date },
    loginOtp: { type: String },
    loginOtpExpiry: { type: Date },
    /* When the last code was sent, so a resend can be rate-limited per person. */
    loginOtpSentAt: { type: Date },
    phoneOtp: { type: String },
    phoneOtpExpiry: { type: Date },
    failedLoginAttempts: { type: Number, default: 0 },
    lockUntil: { type: Date },
    rating: { type: Number, default: 0, min: 0, max: 5 },
    totalSales: { type: Number, default: 0 },
    // Cumulative platform commission charged on this seller's delivered orders.
    totalCommissionEarned: { type: Number, default: 0 },
    totalProducts: { type: Number, default: 0 },
    returnRate: { type: Number, default: 0 },
    avgDeliveryTime: { type: Number, default: 0 },
    performanceScore: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
    isBanned: { type: Boolean, default: false },
    isShadowBanned: { type: Boolean, default: false },
    banReason: { type: String, default: '' },
    bannedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    bannedAt: { type: Date },
    sellerId: { type: String, unique: true, sparse: true },
    // Location fields for proximity-based order routing
    location: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point',
      },
      coordinates: {
        type: [Number], // [longitude, latitude]
        default: [0, 0],
      },
    },
    address: {
      street: { type: String, default: '' },
      city: { type: String, default: '' },
      state: { type: String, default: '' },
      pincode: { type: String, default: '' },
      country: { type: String, default: 'India' },
    },
    // How far from the store an order may be routed to this seller, in km.
    serviceRadius: { type: Number, default: 10, min: 1, max: 50 },
    // Denormalised for the "near you" lists and admin tables without a lookup.
    city: { type: String, default: '' },
    pincode: { type: String, default: '' },
    // Whether the store position came from a map picker/PIN (usable for routing)
    // or is still unset.
    locationResolved: { type: Boolean, default: false },
    locationSource: { type: String, default: '' },
  },
  {
    timestamps: true,
  }
);

// Create 2dsphere index for location-based queries
sellerSchema.index({ location: '2dsphere' });

// Keep the routing flags in step with whatever wrote the coordinates.
sellerSchema.pre('save', async function () {
  const coords = this.location?.coordinates;
  const hasPoint = Array.isArray(coords) && coords.length === 2 && (coords[0] !== 0 || coords[1] !== 0);
  this.locationResolved = hasPoint;
  if (this.address?.city) this.city = this.address.city;
  if (this.address?.pincode) this.pincode = this.address.pincode;
});

sellerSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

sellerSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

sellerSchema.methods.toJSON = function () {
  const obj = this.toObject();
  delete obj.password;
  delete obj.loginOtp;
  delete obj.loginOtpExpiry;
  delete obj.loginOtpSentAt;
  delete obj.phoneOtp;
  delete obj.phoneOtpExpiry;
  return obj;
};
installCodes(sellerSchema, 'seller', 'Seller');

// owner rule 2026-11: 'demo' (fixtures) vs 'live' (real signups/uploads). Bulk purge tooling (deprovision/test reset)
// may only ever remove demo rows - live rows leave the database solely through the per-row admin delete paths in
// services/accountDelete.js, which refuse while open business references them. Real data is never collateral damage.
// dataOrigin: 'demo' rows come only from fixtures; 'live' rows are real business. Bulk purge tooling may
// only remove demo data - a live row leaves the database only through services/accountDelete.js (admin click +
// open-business guard). Owner rule 2026-11: real data is never collateral damage.
sellerSchema.add({ dataOrigin: { type: String, enum: ['demo', 'live'], default: 'live', index: true } });
/* business rows carry the owner-person's age record too (optional, validated
   at the route): "everyone in every case" cannot stop at consumer logins. */
sellerSchema.add({
  dob: { type: String, trim: true },
  guardianConsent: { name: String, email: String, method: String, source: String, consentAt: Date },
});

const Seller = mongoose.model('Seller', sellerSchema);

export default Seller;
