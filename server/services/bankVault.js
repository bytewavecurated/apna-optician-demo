/**
 * A bank account number, encrypted at rest.
 *
 * An operator needs the last four digits to confirm they are paying the right
 * shop. Nobody needs the full number readable in a database dump, a backup, or a
 * replica with weaker access - and the transfer itself goes through Razorpay,
 * which needs the details once, not on every read.
 *
 * AES-256-GCM with its own key derivation, deliberately separate from the TOTP
 * box in services/mfa.js: rotating one must not silently break the other.
 */
import crypto from 'node:crypto';

const deriveKey = () => crypto.createHash('sha256').update(`${process.env.JWT_SECRET}:bank-details-box`).digest();

/** Encrypt an account number. Returns null for empty input rather than storing junk. */
export const encryptAccountNumber = (accountNumber) => {
  const plain = String(accountNumber || '').replace(/\s+/g, '');
  if (!plain) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(), iv);
  const enc = Buffer.concat([cipher.update(Buffer.from(plain, 'utf8')), cipher.final()]);
  return `${iv.toString('base64')}.${cipher.getAuthTag().toString('base64')}.${enc.toString('base64')}`;
};

/** Decrypt it. Returns null on tampering, a wrong key, or malformed input. */
export const decryptAccountNumber = (boxed) => {
  try {
    const [iv, tag, data] = String(boxed || '').split('.');
    if (!iv || !tag || !data) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    const out = Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]);
    return out.toString('utf8');
  } catch {
    return null;
  }
};

/** The last four digits, safe to show, search and print on a statement. */
export const last4 = (accountNumber) =>
  String(accountNumber || '')
    .replace(/\s+/g, '')
    .slice(-4);

/** A display form: "•••• 6789". Never the whole number. */
export const maskedAccount = (accountLast4) => `•••• ${String(accountLast4 || '').slice(-4)}`;
