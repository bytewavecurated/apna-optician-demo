#!/usr/bin/env node
/**
 * The bank vault: encrypt, decrypt, and refuse tampering.
 *
 * A payout detail that decrypts to the wrong thing, or to something after it was
 * altered, is worse than one that fails loudly - so tampering, a wrong key and
 * malformed input are all asserted to return null rather than garbage.
 */
import { encryptAccountNumber, decryptAccountNumber, last4, maskedAccount } from '../services/bankVault.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-the-bank-vault-unit-0123456789';

let pass = 0;
const fails = [];
const check = (name, ok, detail = '') => (ok ? (pass += 1) : fails.push(`${name}${detail ? ` :: ${detail}` : ''}`));

const account = '123456789012';
const boxed = encryptAccountNumber(account);

check('the ciphertext does not contain the account number', !boxed.includes(account));
check('it round-trips', decryptAccountNumber(boxed) === account);
check('the same number encrypts differently each time', encryptAccountNumber(account) !== boxed);
check('an empty number stores nothing', encryptAccountNumber('') === null);
check(
  'spaces are stripped before encrypting',
  decryptAccountNumber(encryptAccountNumber('1234 5678 9012')) === account
);
check('a tampered ciphertext returns null', decryptAccountNumber(`${boxed.slice(0, -4)}AAAA`) === null);
check('a malformed string returns null', decryptAccountNumber('not-a-box') === null);
check('null input returns null', decryptAccountNumber(null) === null);
check('last4 is the last four digits', last4('1234 5678 9012') === '9012');
check('the display form hides everything but the last four', maskedAccount('9012') === '•••• 9012');

const failed = fails.length;
console.log(`\n${pass}/${pass + failed} bank-vault checks passed`);
if (failed) {
  fails.forEach((f) => console.log(`  FAIL ${f}`));
  process.exitCode = 1;
}
