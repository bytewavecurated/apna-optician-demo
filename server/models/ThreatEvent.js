import mongoose from 'mongoose';

/*
 * Threat telemetry per source address: every classified security signal that
 * a machine (not a person) produced, aggregated so the admin page reads as
 * behaviour, not log noise. One row per (ip, kind) window; counts do the
 * shouting.
 */
const threatEventSchema = new mongoose.Schema(
  {
    ip: { type: String, required: true, index: true },
    kind: { type: String, required: true }, // webhook_signature | nosql_operator | recon_probe | honeypot_signup | rate_limit_* | upload_refused | …
    severity: { type: String, enum: ['low', 'medium', 'high'], default: 'medium', index: true },
    count: { type: Number, default: 1 },
    firstAt: { type: Date, default: Date.now },
    lastAt: { type: Date, default: Date.now },
    samplePaths: { type: [String], default: [] },
    userAgents: { type: [String], default: [] },
    accountId: { type: String, default: null }, // when authenticated noise helps trace the account
    blocked: { type: Boolean, default: false },
    blockReason: { type: String, default: '' },
  },
  { versionKey: false }
);
threatEventSchema.index({ ip: 1, kind: 1 }, { unique: true });
threatEventSchema.index({ lastAt: -1 });

const ThreatEvent = mongoose.models.ThreatEvent || mongoose.model('ThreatEvent', threatEventSchema);
export default ThreatEvent;
