/*
 * The single answer to "where do we reach the shop".
 *
 * PUBLIC_DOMAIN (env) is the only server-side line that has to change when the
 * owner confirms the real production domain: transactional-mail contact
 * sentences, invoice support lines and privacy-address strings derive from
 * these helpers. Until then the rebrand placeholder (apnaoptician.in) is the
 * default, and `scripts/rebrand_domain.mjs <old-domain> <new-domain>` sweeps
 * the DISPLAY copy across client, server and docs in one auditable commit.
 * Set PUBLIC_DOMAIN in the deployment env even before that sweep and every
 * OUTBOUND communication is already correct - the sweep then only changes what
 * humans read on screen.
 *
 * (BRAND_NAME exists for the same reason: a rename should be a config event,
 * not a 163-line search.)
 */
import './loadEnv.js';

export const PUBLIC_DOMAIN = String(process.env.PUBLIC_DOMAIN || 'apnaoptician.in')
  .trim()
  .toLowerCase()
  .replace(/^@/, '');
export const BRAND_NAME = String(process.env.BRAND_NAME || 'Apna Optician').trim();

export const mail = (role) => `${role}@${PUBLIC_DOMAIN}`;

/** the four addresses a customer is ever told, in one place */
export const contacts = () => ({
  support: process.env.SUPPORT_EMAIL || mail('support'),
  legal: process.env.LEGAL_EMAIL || mail('legal'),
  privacy: process.env.PRIVACY_EMAIL || mail('privacy'),
  careers: mail('careers'),
});
