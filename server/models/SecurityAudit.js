import mongoose from 'mongoose';

/*
 * Every privileged change to someone else's credentials or bindings is an
 * event with a named actor, a timestamp and what changed (never the value).
 * Without this table, an admin credential reset is indistinguishable from an
 * attacker who stole an admin session — with it, the owner can answer
 * "who turned this account into that one, and when".
 */
const securityAuditSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now, index: true },
    actor: { type: String, required: true }, // 'admin:<id>'
    action: { type: String, required: true }, // reset-password | set-contact | mfa-enable | mfa-disable | recover-lock
    target: { type: String, required: true }, // 'seller:6a...'
    detail: { type: Object, default: {} }, // non-secret shape ({ emailChanged: true })
  },
  { versionKey: false }
);

const SecurityAudit = mongoose.models.SecurityAudit || mongoose.model('SecurityAudit', securityAuditSchema);
export default SecurityAudit;
