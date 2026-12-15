/**
 * A manufacturer's company profile, changed only through review.
 *
 * The details on this page appear on documents raised against the account - the
 * invoice a customer receives, the GSTIN on it - so a maker cannot simply retype
 * them. An edit is a PROPOSAL: the live record keeps trading on what was already
 * approved until the desk accepts the change.
 *
 * That is the whole design. `pendingChanges` holds the proposal, the live fields
 * hold the truth, and nothing is copied across until a human says so.
 */
import Manufacturer from '../models/Manufacturer.js';
import { sendEmail, notify } from './email.js';

const BRAND = 'Apna Optician';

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

/* The fields a proposal may touch. Anything else in a request body is ignored
   rather than written through - an allow-list, not a blocklist. */
const EDITABLE = [
  'companyName',
  'contactPerson',
  'phone',
  'gstin',
  'panNumber',
  'website',
  'about',
  'street',
  'city',
  'state',
  'pincode',
  'brands',
];

const clean = (input = {}) => {
  const out = {};
  for (const key of EDITABLE) {
    if (!(key in input)) continue;
    if (key === 'brands') {
      out.brands = (Array.isArray(input.brands) ? input.brands : String(input.brands || '').split(','))
        .map((b) => String(b).trim())
        .filter(Boolean)
        .slice(0, 60);
    } else {
      out[key] = String(input[key] ?? '')
        .trim()
        .slice(0, 1200);
    }
  }
  /* These two have a shape the tax office cares about; uppercase rather than
     reject, because a maker typing in lower case is not a different company. */
  if (out.gstin) out.gstin = out.gstin.toUpperCase();
  if (out.panNumber) out.panNumber = out.panNumber.toUpperCase();
  return out;
};

/** What the maker sees: live values, and the proposal waiting if there is one. */
export const profileFor = async (manufacturerId) => {
  const m = await Manufacturer.findById(manufacturerId).lean();
  if (!m) return null;
  const live = {};
  for (const key of EDITABLE) live[key] = m[key] ?? (key === 'brands' ? [] : '');
  return {
    live,
    pending: m.pendingChanges || null,
    profileStatus: m.profileStatus || 'approved',
    reviewNote: m.profileReviewNote || '',
  };
};

/** Submit an edit for review. Nothing live changes. */
export const submitProfileChange = async (manufacturerId, input) => {
  const m = await Manufacturer.findById(manufacturerId);
  if (!m) return { ok: false, message: 'Manufacturer not found.' };

  if (m.pendingChanges) {
    return {
      ok: false,
      message: 'A change is already with the desk. It will be reviewed within 3 to 5 business days.',
    };
  }

  const changes = clean(input);
  if (!Object.keys(changes).length) return { ok: false, message: 'Nothing to change.' };
  if (changes.companyName !== undefined && changes.companyName.length < 2) {
    return { ok: false, message: 'Company name is required.' };
  }
  if (changes.gstin && !/^[0-9A-Z]{15}$/.test(changes.gstin)) {
    return { ok: false, message: 'A GSTIN is 15 characters, as issued.' };
  }
  if (changes.panNumber && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(changes.panNumber)) {
    return { ok: false, message: 'A PAN is 10 characters, like AABCU9603R.' };
  }

  m.pendingChanges = changes;
  m.profileStatus = 'pending';
  m.profileSubmittedAt = new Date();
  m.profileReviewNote = '';
  await m.save();

  const email = m.signInEmail || m.email;
  if (email) {
    await sendEmail(
      email,
      'Your profile changes have been received',
      wrap(
        'Change request received',
        `<p>Hello ${m.companyName || 'there'},</p>
         <p>We have your profile changes. Our desk will check them and update your account within
         <strong>3–5 business days</strong>.</p>
         <p>Your current details stay live until then, so nothing on your storefront changes in the meantime.</p>`
      )
    ).catch(() => {});
  }

  return { ok: true, pending: changes };
};

/**
 * The desk's decision.
 *
 * Approving copies the proposal onto the live record and clears it. Rejecting
 * clears the proposal and leaves the live record exactly as it was - the maker
 * keeps trading on what was already approved, which is the owner's rule.
 */
export const decideProfileChange = async (manufacturerId, decision, note = '') => {
  const m = await Manufacturer.findById(manufacturerId);
  if (!m) return { ok: false, message: 'Manufacturer not found.' };
  if (!m.pendingChanges) return { ok: false, message: 'There is no pending change for this account.' };

  const email = m.signInEmail || m.email;
  const proposed = m.pendingChanges;

  if (decision === 'approved') {
    for (const [key, value] of Object.entries(proposed)) m[key] = value;
    m.pendingChanges = undefined;
    m.profileStatus = 'approved';
    m.profileReviewNote = '';
    m.profileDecidedAt = new Date();
    await m.save();

    if (email) {
      await sendEmail(
        email,
        'Your profile changes are live',
        wrap(
          'Changes approved',
          `<p>Hello ${m.companyName || 'there'},</p>
           <p>Your profile changes have been approved and are live on your account.</p>`
        )
      ).catch(() => {});
    }
    return { ok: true, applied: Object.keys(proposed) };
  }

  m.pendingChanges = undefined;
  m.profileStatus = 'rejected';
  m.profileReviewNote = String(note || '').slice(0, 300);
  m.profileDecidedAt = new Date();
  await m.save();

  if (email) {
    await sendEmail(
      email,
      'We could not apply your profile changes',
      wrap(
        'Changes not applied',
        `<p>Hello ${m.companyName || 'there'},</p>
         <p>We could not apply the changes you sent.</p>
         ${m.profileReviewNote ? `<p><strong>What we found:</strong> ${m.profileReviewNote}</p>` : ''}
         <p>Your existing details are unchanged and remain live. One of our executives will reach out to you shortly.</p>`
      )
    ).catch(() => {});
  }
  return { ok: true, status: 'rejected' };
};
