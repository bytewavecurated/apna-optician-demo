/**
 * An order's journey, and the doors that are open at each step.
 *
 * The statuses were a flat list with nothing saying which move was legal from
 * which state, so any route could set any value and the customer's tracking page
 * would jump backwards. This is the state machine: every transition is named,
 * and a move that is not listed is refused.
 *
 * Two of them are handoffs rather than statuses:
 *   - `ready_for_pickup` passes the order from the shop to us;
 *   - `partner_assigned` passes it from us to a rider.
 */
export const ORDER_FLOW = Object.freeze({
  pending: ['confirmed', 'cancelled'],
  confirmed: ['packed', 'cancelled'],
  packed: ['ready_for_pickup', 'cancelled'],
  /* The shop has done its part. Only we can move it from here. */
  ready_for_pickup: ['partner_assigned', 'cancelled'],
  partner_assigned: ['picked_up', 'ready_for_pickup', 'cancelled'],
  picked_up: ['in_transit', 'delivered'],
  in_transit: ['delivered'],
  delivered: ['return_requested'],
  return_requested: ['returned'],
  returned: [],
  cancelled: [],
});

/** Is this move legal? Returns the reason when it is not, so a caller can explain. */
export const canTransition = (from, to) => {
  if (from === to) return { ok: false, reason: 'same-status', message: `The order is already ${to}.` };
  const allowed = ORDER_FLOW[from] || [];
  if (!allowed.includes(to)) {
    return {
      ok: false,
      reason: 'illegal-transition',
      message: `An order that is ${from} cannot become ${to}.`,
    };
  }
  return { ok: true };
};

/** The shop may only hand over an order it has actually packed. */
export const canMarkReady = (order) => canTransition(order.orderStatus, 'ready_for_pickup');

/** A rider may only be named once the shop has asked for one. */
export const canAssignPartner = (order) => canTransition(order.orderStatus, 'partner_assigned');

/**
 * How long a quote may take before we admit we could not find a seller.
 *
 * Five minutes is the promise made to the customer on the product page. It is a
 * constant here so the screen that makes the promise and the sweep that breaks it
 * cannot disagree.
 */
export const QUOTE_WINDOW_MINUTES = Number(process.env.QUOTE_WINDOW_MINUTES) || 5;

export const quoteDeadline = (from = new Date()) =>
  new Date(new Date(from).getTime() + QUOTE_WINDOW_MINUTES * 60 * 1000);

export const quoteExpired = (order, at = new Date()) =>
  order?.pricingStatus === 'pending_quote' && order?.quoteExpiresAt && new Date(order.quoteExpiresAt) < new Date(at);

/** The customer-facing sentence for an order whose price is not settled yet. */
export const quoteMessage = (minutes = QUOTE_WINDOW_MINUTES) =>
  `We are matching a seller for this order. It will be confirmed within ${minutes} minutes.`;
