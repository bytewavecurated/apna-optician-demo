#!/usr/bin/env node
/**
 * "Why is no OTP arriving?" - answered in one command.
 *
 *   node scripts/mail_check.mjs                     # verify credentials only
 *   node scripts/mail_check.mjs you@gmail.com       # verify, then send a test mail
 *   node scripts/mail_check.mjs --to you@gmail.com  # same thing, spelled out
 *
 * It uses the SAME transport the app uses, from the same .env, so a pass here
 * means the app can send and a failure here is the app's failure - with the mail
 * server's own words rather than ours. Nothing is guessed and nothing is
 * retried silently.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

/*
 * This file sits in scripts/, where there is no node_modules - the dependencies
 * belong to server/. Resolving through server/server.js is the same trick the
 * other root-level scripts use, and it means `dotenv` is the app's copy.
 */
const reqServer = createRequire(new URL('../server/server.js', import.meta.url));
const dotenv = reqServer('dotenv');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: process.env.ENV_FILE || path.join(ROOT, 'server', '.env'), quiet: true });

const argv = process.argv.slice(2);
const positional = argv.find((a) => !a.startsWith('-')) || '';
const to = String(
  (argv.find((a) => a.startsWith('--to=')) || '').split('=')[1] || argv[argv.indexOf('--to') + 1] || positional
).trim();

const { isSmtpConfigured, verifyMailTransport, sendOTP } = await import('../server/services/email.js');

console.log('SMTP_HOST :', process.env.SMTP_HOST || '(unset)');
console.log('SMTP_PORT :', process.env.SMTP_PORT || '(default 587)');
console.log('SMTP_USER :', process.env.SMTP_USER || '(unset)');
console.log(
  'SMTP_PASS :',
  process.env.SMTP_PASS
    ? `${'*'.repeat(Math.max(0, process.env.SMTP_PASS.length - 4))}${process.env.SMTP_PASS.slice(-4)} (${process.env.SMTP_PASS.length} chars)`
    : '(unset)'
);
console.log('MAIL_FROM :', process.env.MAIL_FROM || '(unset)');
console.log('NODE_ENV  :', process.env.NODE_ENV || '(unset)');
console.log('');

if (!isSmtpConfigured()) {
  console.error('FAIL  SMTP is not configured: SMTP_HOST, SMTP_USER and SMTP_PASS must all be set.');
  process.exit(1);
}

const verdict = await verifyMailTransport();
if (!verdict.ok) {
  console.error(`FAIL  the mail server refused the connection or the credentials (${verdict.reason}).`);
  console.error(`      ${verdict.error}`);
  console.error('');
  console.error('      Gmail needs a 16-character APP PASSWORD (myaccount.google.com/apppasswords),');
  console.error('      typed without the spaces Google shows. An account password is always refused.');
  process.exit(1);
}
console.log('PASS  SMTP accepted the credentials.');

if (to) {
  const sent = await sendOTP(to, '123456', 'login');
  if (sent.success)
    console.log(`PASS  test message handed to the server for ${to} (messageId ${sent.messageId || 'n/a'}).`);
  else {
    console.error(`FAIL  the send was refused (${sent.reason}): ${sent.error}`);
    process.exit(1);
  }
  console.log('      If it is not in the inbox in a minute, check Spam - Gmail filters its own relay mail.');
}
