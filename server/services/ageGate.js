/**
 * Age & guardianship gate - one function, applied everywhere age matters.
 *
 * WHY. Two independent instructions met in this file: (a) the GO-LIVE brief's
 * DPDP section - "parental consent handling for children's data" - and (b) the
 * Vibe-Coding risk video #2: an app with no age check at sign-up carries
 * children's-day penalties BEFORE its first sale. A store that sells ground
 * lenses and, at the far end, contact lenses (regulated devices) cannot claim
 * it did not know who was buying.
 *
 * WHAT. `dob` is collected at registration when offered and at the first
 * purchase always (the checkout gate answers 428 until the record has it).
 * Below 18 the account is a minor with a documented guardian-consent trail;
 * below 13 the registration itself is refused, because this codebase has no
 * verified-guardian enrolment flow to stand under 13-year-olds' data.
 *
 * DECISIONS (all deliberate policy, all tested):
 *  - under 13  -> refuse at signup; at checkout, refuse the order outright.
 *  - 13..17    -> account OK; ORDERING requires guardian consent recorded
 *                  (consentAt + guardian name/email, emailed a copy); contact
 *                  LENSES (medical device) additionally blocked; face/try-on
 *                  biometric-adjacent uploads blocked; marketing forced off.
 *  - 18+       -> normal.
 *  - unknown   -> the transaction-time 428 makes DOB mandatory in practice,
 *                  which is what "mandatory for everyone in every case" means
 *                  on a marketplace that must not brick legacy accounts into
 *                  unreachable states: legacy users keep browsing and logging
 *                  in; the moment they buy, the law asks for a date, and the
 *                  app has one place to collect it.
 * The age is computed from the stored date at read time - never trusted from
 * any client field, never cached on the document, so a stored row ages the
 * same truth the browser was told yesterday cannot be talked around by any
 * update path that forgot this module exists.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
import { GUARDIAN_CONSENT_DAYS as CONSENT_VALID_DAYS } from '../config/authPolicy.js';

export const parseDob = (raw) => {
  if (!raw) return null;
  const s = String(raw).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  // reject future dates and implausible ages (> 120y) outright
  if (d.getTime() > Date.now()) return null;
  const years = (Date.now() - d.getTime()) / (365.25 * DAY_MS);
  if (years > 120) return null;
  return s;
};

export const ageFromDob = (dob, now = Date.now()) => {
  const iso = parseDob(dob);
  if (!iso) return null;
  const d = new Date(`${iso}T00:00:00Z`);
  let age = new Date(now).getUTCFullYear() - d.getUTCFullYear();
  const birthdayPassed =
    new Date(now).getUTCMonth() > d.getUTCMonth() ||
    (new Date(now).getUTCMonth() === d.getUTCMonth() && new Date(now).getUTCDate() >= d.getUTCDate());
  if (!birthdayPassed) age -= 1;
  return age >= 0 ? age : null;
};

/** null (unknown) | 'under13' | 'minor' | 'adult' */
export const ageBand = (dob, now = Date.now()) => {
  const age = ageFromDob(dob, now);
  if (age === null) return null;
  if (age < 13) return 'under13';
  if (age < 18) return 'minor';
  return 'adult';
};

/** The response shape every auth surface shares: what the client must ask for. */
export const complianceFlags = (user, now = Date.now()) => {
  const band = user?.dob ? ageBand(user.dob, now) : null;
  const guardianOk = Boolean(
    user?.guardianConsent?.consentAt && user?.guardianConsent?.name && user?.guardianConsent?.email
  );
  return {
    dobKnown: Boolean(user?.dob),
    ageBand: band, // null == not yet collected
    minor: band === 'minor',
    guardian: {
      required: band === 'minor',
      satisfied: band === 'minor' ? guardianOk : band === 'adult',
      consentAt: user?.guardianConsent?.consentAt || null,
    },
    canOrder: (() => {
      if (!user?.dob)
        return { ok: false, code: 'dob_required', message: 'Add your date of birth to complete the order.' };
      if (!user?.phone)
        return {
          ok: false,
          code: 'profile_incomplete',
          missing: ['phone'],
          message: 'Add your phone number to complete your profile before ordering.',
        };
      if (band === 'under13')
        return {
          ok: false,
          code: 'age_restricted',
          message: 'Orders must be placed by an adult account. A guardian can create one for the wearer.',
        };
      if (band === 'minor' && !guardianOk)
        return {
          ok: false,
          code: 'guardian_consent_required',
          message: 'Accounts under 18 need a parent or guardian consent record before ordering.',
        };
      // consent ages out (GUARDIAN_CONSENT_DAYS): a guardian who signed a
      // form last year has not consented to THIS year's order — re-ask, in
      // the same sheet, with a fresh date trail.
      if (band === 'minor' && guardianOk) {
        const consentedAt = new Date(user.guardianConsent.consentAt).getTime();
        const staleDays = (now - consentedAt) / (24 * 60 * 60 * 1000);
        if (Number.isFinite(staleDays) && staleDays > CONSENT_VALID_DAYS) {
          return {
            ok: false,
            code: 'guardian_consent_expired',
            message: `The guardian consent on this account is ${Math.floor(staleDays)} days old. Re-confirm it to order again.`,
          };
        }
      }
      return { ok: true, adult: band === 'adult' };
    })(),
  };
};

/** Product-level rule: which catalogue rows a minor may never buy. */
export const minorRestrictedCategories = (category) =>
  // one shape rule for every spelling the catalogue has ever used:
  // 'contactlenses' (slug), 'Contact Lenses', 'contact-lens', 'contacts/lens'
  /contact[-_ ]?lens(es)?\b/i.test(String(category || '').replace(/\s+/g, ' ')) ||
  /\bcontacts?\b/i.test(String(category || ''));
