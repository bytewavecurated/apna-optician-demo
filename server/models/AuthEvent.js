import mongoose from 'mongoose';

/**
 * One row per sign-in attempt, per role, with the facts that answer "who got in,
 * from where, and did it work".
 *
 * The security ring in services/securityEvents.js is deliberately different: it
 * is bounded, in-memory and holds only REFUSALS that matter, for a glance during
 * an incident. This is the durable record - it survives a restart, it keeps the
 * successes as well as the failures, and it is what the console page reads. Two
 * different jobs, so two different stores rather than one overloaded one.
 *
 * Nothing secret is stored: never the password, never the OTP, never the digest.
 * The email is kept because an operator needs to answer "did THIS person get
 * in", and that is the whole point of the page.
 */
const authEventSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now, index: true },
    role: {
      type: String,
      enum: [
        'customer',
        'admin',
        'seller',
        'staff',
        'executive',
        'deliveryPartner',
        'manufacturer',
        'manufacturerSeller',
        'unknown',
      ],
      default: 'unknown',
      index: true,
    },
    email: { type: String, lowercase: true, trim: true, default: '', index: true },
    /* what was attempted */
    action: {
      type: String,
      enum: ['password', 'otp_request', 'otp_verify', 'reset_request'],
      default: 'password',
      index: true,
    },
    /* what happened */
    outcome: {
      type: String,
      enum: ['success', 'failure', 'locked', 'throttled'],
      default: 'failure',
      index: true,
    },
    status: { type: Number, default: 0 },
    reason: { type: String, default: '' },
    ip: { type: String, default: '' },
    userAgent: { type: String, default: '' },
    path: { type: String, default: '' },
    /* how long the request took, so "the OTP page is slow" is a number */
    ms: { type: Number, default: 0 },
  },
  { versionKey: false }
);

/* The page's default view: newest first, optionally narrowed. */
authEventSchema.index({ at: -1 });
authEventSchema.index({ role: 1, at: -1 });
authEventSchema.index({ outcome: 1, at: -1 });

export default mongoose.model('AuthEvent', authEventSchema);
