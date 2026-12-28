import mongoose from 'mongoose';
import { complianceFlags } from '../services/ageGate.js';
import { normalizeEmail } from '../services/securityNet.js';
import { installCodes } from '../services/entityIds.js';
import bcrypt from 'bcryptjs';

const addressSchema = new mongoose.Schema({
  name: { type: String, default: '' },
  street: { type: String, required: true },
  city: { type: String, required: true },
  state: { type: String, required: true },
  pincode: { type: String, required: true },
  phone: { type: String, required: true },
  isDefault: { type: Boolean, default: false },
});

const prescriptionSchema = new mongoose.Schema({
  // The route requires a document *or* typed powers, so a saved record without a
  // file is legitimate; keeping `required` here rejected the typed-only case
  // twice over and surfaced it as a 500 instead of the route's clearer 400.
  fileUrl: { type: String, default: '' },
  prescriptionType: { type: String, enum: ['single_vision', 'bifocal', 'progressive', 'contact_lens'] },
  lensType: { type: String },
  notes: { type: String, default: '' },
  eyePower: {
    leftEye: { sph: String, cyl: String, axis: String },
    rightEye: { sph: String, cyl: String, axis: String },
    pd: String,
  },
  uploadedAt: { type: Date, default: Date.now },
  /*
   * Which verification record this saved line produced, and what became of it.
   * Without the link, a customer's list could not show whether a prescription
   * had been checked, and matching records by upload time or file name would be
   * a guess that silently attaches the wrong decision to the wrong entry.
   */
  verificationId: { type: mongoose.Schema.Types.ObjectId, ref: 'PrescriptionVerification' },
  verificationStatus: { type: String, default: 'pending' },
  verificationNote: { type: String, default: '' },
});

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Name is required'], trim: true },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email'],
    },
    whatsappOptIn: { type: Boolean, default: false },
    reorderReminders: { type: Boolean, default: false },
    phone: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      match: [/^\d{10}$/, 'Please provide a valid 10-digit phone number'],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [6, 'Password must be at least 6 characters'],
    },
    role: {
      type: String,
      enum: ['user', 'admin', 'staff'],
      default: 'user',
    },
    avatar: { type: String, default: '' },
    addresses: [addressSchema],
    wishlist: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
    prescriptions: [prescriptionSchema],
    resetOtp: { type: String },
    resetOtpExpiry: { type: Date },
    loginOtp: { type: String },
    loginOtpExpiry: { type: Date },
    /* When the last code was sent, so a resend can be rate-limited per person. */
    loginOtpSentAt: { type: Date },
    loginTokenExpiry: { type: Date },
    failedLoginAttempts: { type: Number, default: 0 },
    lockUntil: { type: Date },
    isActive: { type: Boolean, default: true },
    isBanned: { type: Boolean, default: false },
    isShadowBanned: { type: Boolean, default: false },
    banReason: { type: String, default: '' },
    bannedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    bannedAt: { type: Date },
    userId: { type: String, unique: true, sparse: true },
  },
  {
    timestamps: true,
  }
);

userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

userSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

userSchema.methods.toJSON = function () {
  const obj = this.toObject();
  delete obj.password;
  delete obj.resetOtp;
  delete obj.resetOtpExpiry;
  delete obj.loginTokenExpiry;
  /* Every payload that carries a user also carries what the CLIENT must do
     about age - login, /me and admin lists all inherit this one line, so the
     storefront gate and the console view cannot drift from the API's truth. */
  obj.compliance = complianceFlags(this);
  return obj;
};
installCodes(userSchema, 'user', 'User');

// owner rule 2026-11: 'demo' (fixtures) vs 'live' (real signups/uploads). Bulk purge tooling (deprovision/test reset)
// may only ever remove demo rows - live rows leave the database solely through the per-row admin delete paths in
// services/accountDelete.js, which refuse while open business references them. Real data is never collateral damage.
// dataOrigin: 'demo' rows come only from fixtures; 'live' rows are real business. Bulk purge tooling may
// only remove demo data - a live row leaves the database only through services/accountDelete.js (admin click +
// open-business guard). Owner rule 2026-11: real data is never collateral damage.
/*
 * Age & guardianship (services/ageGate.js): dob stays a STRING 'YYYY-MM-DD' -
 * a Date drags timezone rounding into an age decision, and an age decision is
 * a legal line, not a timestamp. guardianConsent is the DPFP-facing record
 * (name, email, method, when); marketing consent becomes explicit (null =
 * never asked) so a minor's forced-off state is distinguishable from an
 * adult's unasked state instead of silently sharing `false`.
 */
userSchema.add({
  dob: { type: String, trim: true },
  guardianConsent: {
    name: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    method: { type: String },
    source: { type: String },
    consentAt: { type: Date },
  },
  marketingOptIn: { type: Boolean, default: null },
});
/* alias-normalised identity key (attack 25): uniqueness/lookups read this,
   delivery still uses the literal email the customer typed. Pre-save keeps
   legacy rows self-healing: the first save any flow performs backfills it. */
userSchema.add({ emailAliasKey: { type: String, index: true } });
userSchema.pre('save', function aliasKeyBeforeSave(next) {
  if (this.email) this.emailAliasKey = normalizeEmail(this.email);
});

userSchema.add({ dataOrigin: { type: String, enum: ['demo', 'live'], default: 'live', index: true } });
const User = mongoose.model('User', userSchema);

export default User;
