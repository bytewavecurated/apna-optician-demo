#!/usr/bin/env node
/*
 * mail_probe.mjs — prove the transactional mail pipe end to end, OUTSIDE the
 * login flow, in one typed command:
 *
 *   node scripts/mail_probe.mjs someone@inbox.test            # uses .env
 *   ENV_FILE=server/.env node scripts/mail_probe.mjs me@gmail.com
 *
 * It sends one real OTP-shaped mail through exactly the code every OTP in the
 * app uses (SMTP), and prints WHAT
 * happened with a reason: delivered (message id), refused (the honest dev
 * fallback), or failed (provider error text, truncated). No log spelunking,
 * no triggering step-up four times just to test a key.
 *
 * scripts/mail_check.mjs is the newer sibling and the one to reach for: it also
 * verifies the credentials WITHOUT sending, which is what you want when the
 * question is "is the app password right". This one stays because it sends a
 * real message end to end.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnvFile } from './envLite.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnvFile(process.env.ENV_FILE || path.join(ROOT, '.env'));

const to = process.argv[2] || '';
if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
  console.error('usage: node scripts/mail_probe.mjs <recipient email>');
  process.exit(2);
}

const email = await import('../server/services/email.js');
console.log(
  `transport: ${email.isSmtpConfigured() ? `SMTP (${process.env.SMTP_HOST}:${process.env.SMTP_PORT || 587})` : 'NONE configured'}`
);
if (!email.mailUsable()) {
  console.log(
    'mailUsable=false - OTP flows will answer with the honest refusal (or devCode outside production). Set SMTP_HOST, SMTP_USER and SMTP_PASS to fix.'
  );
  process.exit(1);
}
const code = String(100000 + Math.floor(Math.random() * 900000));
const t0 = Date.now();
const res = await email.sendOTP(to, code, 'login');
console.log(
  `${((Date.now() - t0) / 1000).toFixed(1)}s →`,
  JSON.stringify({ ...res, code: res.success ? '(sent — check inbox; it is ' + code + ')' : undefined })
);
if (res.success && res.delivered)
  console.log(
    'DELIVERED — the provider accepted it. If it is not in the inbox within a minute, check spam once, then check SPF/DKIM on the sending domain.'
  );
if (res.success && !res.delivered)
  console.log(
    'NOT delivered but handled honestly:',
    res.reason,
    '(this is the dev-fallback shape; production would have refused the login step instead).'
  );
if (!res.success) console.log('FAILED:', res.reason, res.error || '');
process.exit(res.success ? 0 : 1);
