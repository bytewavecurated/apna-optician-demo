import mongoose from 'mongoose';

/*
 * Per-principal authentication posture, ONE collection for every console.
 * Storing it apart from the identity documents (rather than seven different
 * schemas with four copied fields each) is what makes the policy above
 * enforceable in one join: successful-login counters, step-up timestamps,
 * TOTP enrolment, and the admin-managed enforcement flag all live here.
 */
const mfaStateSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true }, // `${type}:${id}`
    type: { type: String, required: true }, // admin | seller | staff | executive | manufacturer | manufacturerSeller | deliveryPartner
    id: { type: String, required: true },
    enforced: { type: Boolean, default: false }, // owner-flag: step-up even before the counter
    loginsSinceStepup: { type: Number, default: 0 },
    lastStepupAt: { type: Date, default: null },
    totpSecretEnc: { type: String, default: null }, // AES-256-GCM under a derived key; null = not enrolled
    totpEnabledAt: { type: Date, default: null },
    updatedAt: { type: Date, default: Date.now },
    pendingBinding: { email: String, phone: String, requestedBy: String, requestedAt: Date },
    codeDigest: { type: String, default: null },
    codeExpires: { type: Date, default: null },
    badCodeAttempts: { type: Number, default: 0 },
  },
  { versionKey: false }
);
mfaStateSchema.index({ type: 1, id: 1 });

const MFAState = mongoose.models.MFAState || mongoose.model('MFAState', mfaStateSchema);
export default MFAState;
