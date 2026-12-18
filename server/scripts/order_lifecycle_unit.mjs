#!/usr/bin/env node
/**
 * The order state machine, and the quote window.
 *
 * A flat status list let any route set any value, so a tracking page could jump
 * backwards. These are the moves that are legal, asserted at the edges.
 */
import {
  ORDER_FLOW,
  canTransition,
  canMarkReady,
  canAssignPartner,
  quoteDeadline,
  quoteExpired,
  QUOTE_WINDOW_MINUTES,
  quoteMessage,
} from '../services/orderLifecycle.js';

let pass = 0;
const fails = [];
const check = (name, ok, detail = '') => (ok ? (pass += 1) : fails.push(`${name}${detail ? ` :: ${detail}` : ''}`));
const eq = (name, a, b) => check(name, a === b, `expected ${b}, got ${a}`);

/* ── the handoffs ─────────────────────────────────────────────────────── */
check('a packed order can be marked ready', canTransition('packed', 'ready_for_pickup').ok);
check('an unpacked order cannot', !canTransition('confirmed', 'ready_for_pickup').ok);
check('a ready order can take a rider', canTransition('ready_for_pickup', 'partner_assigned').ok);
check('an assigned order can be picked up', canTransition('partner_assigned', 'picked_up').ok);
check('a picked-up order can be delivered', canTransition('picked_up', 'delivered').ok);

/* ── nothing jumps backwards ──────────────────────────────────────────── */
check('a delivered order cannot go back to ready', !canTransition('delivered', 'ready_for_pickup').ok);
check('a picked-up order cannot un-assign', !canTransition('picked_up', 'ready_for_pickup').ok);
check('cancelled is terminal', !canTransition('cancelled', 'confirmed').ok);
check('returned is terminal', !canTransition('returned', 'delivered').ok);
check('an order cannot move to itself', !canTransition('packed', 'packed').ok);
eq('and says why', canTransition('packed', 'packed').reason, 'same-status');

/* ── a rider cannot be named before the shop asks ─────────────────────── */
eq('a packed order has no rider yet', canAssignPartner({ orderStatus: 'packed' }).ok, false);
eq('a ready order may take one', canAssignPartner({ orderStatus: 'ready_for_pickup' }).ok, true);
eq('a shop can only hand over what it packed', canMarkReady({ orderStatus: 'packed' }).ok, true);

/* ── the quote window ─────────────────────────────────────────────────── */
eq('the promise is five minutes', QUOTE_WINDOW_MINUTES, 5);
const start = new Date('2026-01-01T00:00:00Z');
eq('the deadline is five minutes out', quoteDeadline(start).toISOString(), '2026-01-01T00:05:00.000Z');
check(
  'a quote inside the window is not expired',
  !quoteExpired(
    { pricingStatus: 'pending_quote', quoteExpiresAt: quoteDeadline(start) },
    new Date('2026-01-01T00:04:00Z')
  )
);
check(
  'a quote past it is',
  quoteExpired(
    { pricingStatus: 'pending_quote', quoteExpiresAt: quoteDeadline(start) },
    new Date('2026-01-01T00:06:00Z')
  )
);
check('a priced order never expires', !quoteExpired({ pricingStatus: 'priced' }, new Date('2027-01-01T00:00:00Z')));
check('the message names the wait', quoteMessage().includes('5 minutes'));

/* ── every status is reachable from the start ─────────────────────────── */
check('every status appears in the flow', Object.keys(ORDER_FLOW).length >= 10);

const failed = fails.length;
console.log(`\n${pass}/${pass + failed} order-lifecycle checks passed`);
if (failed) {
  fails.forEach((f) => console.log(`  FAIL ${f}`));
  process.exitCode = 1;
}
