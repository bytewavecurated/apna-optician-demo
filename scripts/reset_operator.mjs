#!/usr/bin/env node
/*
 * reset_operator.mjs — break glass from the SERVER, not from the internet.
 *
 * Clears password locks, resets the step-up counter and (with --totp) removes
 * an enrolled authenticator secret for one console account. Run it on the VPS
 * over SSH: the ability to run this IS the admin-of-admins credential, so in
 * production it refuses to act unless RUNNER_CONFIRM=YES is typed.
 *
 *   node scripts/reset_operator.mjs --email you@apnaoptician.in [--totp]
 *   node scripts/reset_operator.mjs --email you@apnaoptician.in --password '<new>'
 *   node scripts/reset_operator.mjs --email you@apnaoptician.in --make-admin
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnvFile } from './envLite.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnvFile(process.env.ENV_FILE || path.join(ROOT, '.env'));
const reqMod = createRequire(path.join(ROOT, 'server', 'server.js'));

const argv = process.argv.slice(2);
const at = argv.indexOf('--email');
const email = String((argv.find((a) => a.startsWith('--email=')) || '').split('=')[1] || argv[at + 1] || '');
const dropTotp = argv.includes('--totp');
const makeAdmin = argv.includes('--make-admin');
const pwAt = argv.indexOf('--password');
const newPassword = String((argv.find((a) => a.startsWith('--password=')) || '').split('=')[1] || argv[pwAt + 1] || '');
if (!email) {
  console.error(
    'usage: node scripts/reset_operator.mjs --email <console account> [--totp] [--password <new>] [--make-admin]'
  );
  process.exit(2);
}
if (process.env.NODE_ENV === 'production' && process.env.RUNNER_CONFIRM !== 'YES') {
  console.error('production: re-run with RUNNER_CONFIRM=YES to prove a human typed this on the server');
  process.exit(2);
}

const mongoose = reqMod('mongoose');
await mongoose.connect(process.env.MONGODB_URI);
const User = (await import('../server/models/User.js')).default;
const { default: SecurityAudit } = await import('../server/models/SecurityAudit.js');
const mfa = await import('../server/services/mfa.js');

const doc = await User.findOne({ email });
if (!doc) {
  console.error(`no account for ${email}`);
  await mongoose.disconnect();
  process.exit(1);
}
doc.failedLoginAttempts = 0;
doc.lockUntil = null;

/*
 * A known password, set from the server.
 *
 * The bootstrap administrator is created once and never overwrites an existing
 * account's password (an env file that reset a console password on every boot
 * would be a backdoor). That leaves one gap: an operator who cannot receive the
 * reset mail - or who never knew the original password - has no way in at all.
 * This closes it, and only from a shell on the machine, which is the
 * admin-of-admins credential this script already is.
 */
if (newPassword) {
  if (newPassword.length < 12) {
    console.error('refusing: --password must be at least 12 characters.');
    await mongoose.disconnect();
    process.exit(2);
  }
  doc.password = newPassword; // re-hashed by the model's pre-save hook
}
if (makeAdmin) {
  doc.role = 'admin';
  doc.isActive = true;
  doc.isBanned = false;
}
await doc.save();
const st = await mfa.getMfaState('admin', String(doc._id));
st.loginsSinceStepup = 0;
st.enforced = false;
if (dropTotp) st.totpSecretEnc = null;
await st.save();
await SecurityAudit.create({
  actor: 'cli:reset_operator',
  action: 'operator-reset',
  target: email,
  detail: { droppedTotp: dropTotp, passwordChanged: Boolean(newPassword), promotedToAdmin: makeAdmin },
});
console.log(
  `OK — ${email}: locks cleared, step-up counter reset${dropTotp ? ', TOTP secret REMOVED' : ''}` +
    `${newPassword ? ', password SET' : ''}${makeAdmin ? ', promoted to admin' : ''}. Sign in now, then enrol an authenticator.`
);
await mongoose.disconnect();
process.exit(0);
