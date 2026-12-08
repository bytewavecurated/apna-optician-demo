/*
 * Role capability registry — the machine-readable answer to "what is this job
 * allowed to do". Enforcement itself lives in the route gates; this table
 * EXISTS so the staff console and security pages can show the contract, and so
 * anyone adding a privileged route later is visibly obliged to update a list.
 */
import { CONSOLE_ROLES } from '../config/authPolicy.js';

export const ROLE_CAPABILITIES = {
  admin: [
    'full catalogue + pricing',
    'order operations',
    'payments & payouts',
    'users & credential recovery',
    'security & governance settings',
    'content & banners',
    'discounts & campaigns',
    'analytics',
  ],
  staff: [
    'order queue (accept / reject / assign)',
    'returns desk',
    'delivery coordination',
    'catalogue edits within assigned stores',
  ],
  doc_verifier: ['prescription verification queue', 'read prescription files assigned to them'],
  seller: ['own shop catalogue', 'own orders fulfilment', 'own payouts and invoices'],
  manufacturer: ['brand catalogue and supply deck', 'supply-claim approvals', 'own payouts'],
  manufacturerSeller: ['retail desk under a brand', 'accept routing for held stock'],
  executive: ['assigned deliveries and exceptions', 'partner coordination', 'delivery reports'],
  deliveryPartner: ['own run sheet', 'proof-of-delivery upload', 'own payout history'],
};

export const consoleRoles = CONSOLE_ROLES;
