/**
 * The verification gate.
 *
 * A seller cannot sell, and cannot touch their bank details, until the Apna
 * Optician desk has approved the account. That single rule has three moments:
 * the application is submitted, the desk decides, and the seller is told. Each
 * one sends a different, specific email - a generic "status updated" note would
 * leave a shopkeeper refreshing a page with no idea what to do next.
 *
 * Rejection never pauses the account and never discards the old data: the shop
 * keeps trading on what was already approved, the seller is told why, and they are
 * told an executive will reach out. That is the owner's rule and it is enforced
 * here rather than left to whichever screen happens to render.
 */
import Seller from '../models/Seller.js';
import SellerBankDetails from '../models/SellerBankDetails.js';
import { validateBankDetails } from './payoutRules.js';
import { encryptAccountNumber, last4, maskedAccount } from './bankVault.js';
import { sendEmail, notify } from './email.js';

const BRAND = 'Apna Optician';

/** A small helper so every message carries the same signature. */
const wrap = (heading, body) => `
  <div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px">
    <div style="background:#244b62;padding:18px;border-radius:10px 10px 0 0;text-align:center">
      <h1 style="color:#fff;margin:0;font-size:18px">${BRAND}</h1>
    </div>
    <div style="background:#f9f9f9;padding:26px;border-radius:0 0 10px 10px;color:#333;font-size:15px;line-height:1.55">
      <h2 style="color:#244b62;margin:0 0 12px;font-size:17px">${heading}</h2>
      ${body}
    </div>
  </div>`;

/* ── bank details ──────────────────────────────────────────────────────── */

/**
 * Submit or replace the bank account. Only allowed once the account is verified,
 * so a seller cannot swap the account they are paid into while their identity is
 * still unconfirmed.
 */
export const submitBankDetails = async (sellerId, input) => {
  const seller = await Seller.findById(sellerId);
  if (!seller) return { ok: false, message: 'Seller not found.' };

  const verified = seller.verificationStatus === 'verified' || seller.isVerified === true;
  if (!verified) {
    return { ok: false, message: 'Your account must be verified before you can add bank details.' };
  }

  const shape = validateBankDetails({
    accountNumber: input?.accountNumber,
    ifsc: input?.ifsc,
    accountHolder: input?.accountHolder,
    bankName: input?.bankName,
  });
  if (!shape.ok) return { ok: false, message: shape.errors.join(' '), errors: shape.errors };

  const existing = await SellerBankDetails.findOne({ seller: sellerId });
  if (existing && existing.status === 'pending') {
    return { ok: false, message: 'Your details are already with the desk for verification.' };
  }

  const fields = {
    seller: sellerId,
    accountHolder: shape.value.accountHolder,
    bankName: shape.value.bankName,
    ifsc: shape.value.ifsc,
    accountLast4: last4(shape.value.accountNumber),
    accountNumberEnc: encryptAccountNumber(shape.value.accountNumber),
    branch: String(input?.branch || '').slice(0, 80),
    status: 'pending',
    submittedAt: new Date(),
    rejectionReason: '',
  };

  const saved = existing
    ? await SellerBankDetails.findOneAndUpdate({ seller: sellerId }, { $set: fields }, { new: true })
    : await SellerBankDetails.create(fields);

  await sendEmail(
    seller.email,
    'Your bank details have been received',
    wrap(
      'We have your bank details',
      `<p>Hello ${seller.shopName || seller.name || 'there'},</p>
       <p>We have received your bank details ending <strong>${maskedAccount(saved.accountLast4)}</strong>.</p>
       <p>Our desk will check them and update your account within <strong>3–5 business days</strong>. You will get
       another email the moment they are verified.</p>`
    )
  ).catch(() => {});

  await notify(
    seller.email,
    'Bank details received',
    'We are verifying your bank details — 3 to 5 business days.'
  ).catch(() => {});

  return { ok: true, bank: { accountLast4: saved.accountLast4, status: saved.status, ifsc: saved.ifsc } };
};

/** The admin's decision on a bank account. */
export const decideBankDetails = async (bankId, decision, note = '', by = 'admin') => {
  const bank = await SellerBankDetails.findById(bankId);
  if (!bank) return { ok: false, message: 'Bank details not found.' };

  const seller = await Seller.findById(bank.seller);
  if (!seller) return { ok: false, message: 'Seller not found.' };

  if (decision === 'verified') {
    bank.status = 'verified';
    bank.verifiedAt = new Date();
    bank.rejectionReason = '';
    await bank.save();

    await sendEmail(
      seller.email,
      'Your bank details are verified',
      wrap(
        'Bank details verified',
        `<p>Hello ${seller.shopName || seller.name || 'there'},</p>
         <p>Your bank account ending <strong>${maskedAccount(bank.accountLast4)}</strong> has been verified, and your
         account is open for selling and payouts.</p>`
      )
    ).catch(() => {});
    await notify(
      seller.email,
      'Bank details verified',
      'Your account is open — you can sell and request payouts.'
    ).catch(() => {});
    return { ok: true, bank };
  }

  bank.status = 'rejected';
  bank.rejectedAt = new Date();
  bank.rejectionReason = String(note || '').slice(0, 300);
  bank.reviewedBy = by;
  await bank.save();

  await sendEmail(
    seller.email,
    'We could not verify your bank details',
    wrap(
      'Bank details need another look',
      `<p>Hello ${seller.shopName || seller.name || 'there'},</p>
       <p>We could not verify the bank account ending <strong>${maskedAccount(bank.accountLast4)}</strong>.</p>
       ${bank.rejectionReason ? `<p><strong>Reason:</strong> ${bank.rejectionReason}</p>` : ''}
       <p>Nothing else on your account has changed. One of our executives will reach out to you shortly to put it
       right.</p>`
    )
  ).catch(() => {});

  return { ok: true, bank };
};

/* ── the account itself ────────────────────────────────────────────────── */

/** A seller submits their account for review. */
export const submitAccount = async (sellerId) => {
  const seller = await Seller.findById(sellerId);
  if (!seller) return { ok: false, message: 'Seller not found.' };

  const missing = [];
  if (!seller.shopName && !seller.name) missing.push('shop name');
  if (!seller.email) missing.push('email');
  if (!seller.phone) missing.push('phone');
  if (missing.length) {
    return { ok: false, message: `Complete your profile first — missing: ${missing.join(', ')}.` };
  }

  seller.verificationStatus = 'pending';
  seller.verificationSubmittedAt = new Date();
  await seller.save();

  await sendEmail(
    seller.email,
    'Your account is with us for verification',
    wrap(
      'Application received',
      `<p>Hello ${seller.shopName || seller.name || 'there'},</p>
       <p>Your application is with the ${BRAND} desk. We will verify it within <strong>3–5 business days</strong>.</p>
       <p>You will get another email as soon as your account is open and you can start selling.</p>`
    )
  ).catch(() => {});

  return { ok: true, status: seller.verificationStatus };
};

/** The admin's decision on the account. */
export const decideAccount = async (sellerId, decision, note = '') => {
  const seller = await Seller.findById(sellerId);
  if (!seller) return { ok: false, message: 'Seller not found.' };

  if (decision === 'verified') {
    seller.verificationStatus = 'verified';
    seller.isVerified = true; // keep the older readers in step
    seller.verificationDecidedAt = new Date();
    seller.verificationNote = '';
    await seller.save();

    await sendEmail(
      seller.email,
      'Your account is verified',
      wrap(
        'You are open for business',
        `<p>Hello ${seller.shopName || seller.name || 'there'},</p>
         <p>Your account is verified. You can now list products, take orders and request payouts.</p>`
      )
    ).catch(() => {});
    return { ok: true, status: 'verified' };
  }

  /*
   * Rejected: the account is NOT paused and nothing already approved is thrown
   * away. The seller is told why and told a person will call them.
   */
  seller.verificationStatus = 'rejected';
  seller.isVerified = false;
  seller.verificationDecidedAt = new Date();
  seller.verificationNote = String(note || '').slice(0, 300);
  await seller.save();

  await sendEmail(
    seller.email,
    'We need to check something on your account',
    wrap(
      'One of our team will reach out',
      `<p>Hello ${seller.shopName || seller.name || 'there'},</p>
       <p>We could not verify your account on this occasion.</p>
       ${seller.verificationNote ? `<p><strong>What we found:</strong> ${seller.verificationNote}</p>` : ''}
       <p>Your existing details stay as they are, and one of our executives will contact you shortly to resolve it.</p>`
    )
  ).catch(() => {});

  return { ok: true, status: 'rejected' };
};
