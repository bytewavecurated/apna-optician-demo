/**
 * A delivery partner's payout rules, which are deliberately not a seller's.
 *
 * A partner is paid daily for the rides they actually completed, so the window is
 * a day, not a fortnight; the cap is two requests a day rather than one open
 * request; and the money is smaller and more frequent, which is why the floor and
 * ceiling are 50 and 5,000 rather than 1,000 and 1,00,000.
 *
 * The day is Asia/Kolkata, not UTC. A partner finishing a ride at 11pm IST is on
 * the same day as one finishing at 1pm; counting in UTC would hand them a fresh
 * allowance five and a half hours early and quietly double what they can withdraw.
 */
export const PARTNER_MIN_PAYOUT = 50;
export const PARTNER_MAX_PAYOUT = 5000;
/* Two requests per calendar day, in IST. */
export const PARTNER_DAILY_REQUESTS = 2;

const IST_OFFSET_MINUTES = 330;

/** The IST calendar day a moment falls in, as YYYY-MM-DD. */
export const istDay = (at = new Date()) => {
  const shifted = new Date(new Date(at).getTime() + IST_OFFSET_MINUTES * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
};

/** How many requests this partner has already made today. */
export const requestsToday = (requests = [], at = new Date()) => {
  const day = istDay(at);
  return (requests || []).filter((r) => istDay(r.requestedAt || r.createdAt || at) === day).length;
};

/**
 * May this partner raise a request, and for how much?
 *
 * `amount` is validated rather than trusted: a negative, a NaN, a string, an
 * amount above the daily ceiling or above what they have earned are all refused,
 * because this is money leaving the business and the caller may be a script.
 */
export const checkPartnerPayout = ({ amount, earned, requests = [], at = new Date() } = {}) => {
  const fail = (reason, message) => ({ ok: false, reason, message });

  const used = requestsToday(requests, at);
  if (used >= PARTNER_DAILY_REQUESTS) {
    return fail(
      'daily-limit',
      `You have already made ${PARTNER_DAILY_REQUESTS} payout requests today. The allowance renews tomorrow.`
    );
  }

  const value = typeof amount === 'number' ? amount : Number(amount);
  if (!Number.isFinite(value)) return fail('not-a-number', 'The payout amount is not a number.');
  if (value <= 0) return fail('not-positive', 'A payout must be a positive amount.');
  if (value < PARTNER_MIN_PAYOUT) return fail('below-minimum', `The minimum payout is ₹${PARTNER_MIN_PAYOUT}.`);
  if (value > PARTNER_MAX_PAYOUT) {
    return fail('above-maximum', `A single payout may not exceed ₹${PARTNER_MAX_PAYOUT} today.`);
  }

  const available = Number(earned);
  if (!Number.isFinite(available) || available <= 0) return fail('no-balance', 'There is nothing to pay out yet.');
  if (value > available) return fail('exceeds-balance', 'A payout cannot exceed the earnings available.');

  return {
    ok: true,
    amount: Math.round(value * 100) / 100,
    requestsUsedToday: used,
    requestsRemainingToday: PARTNER_DAILY_REQUESTS - used,
  };
};

/**
 * What a partner earned for a leg.
 *
 * ₹50 per 3 km block, floored, and never less than one block - the same rule the
 * seller is charged against, so the platform margin stays exactly ₹10 a block.
 */
export const partnerLegEarning = ({ distanceKm = 0, blocks } = {}) => {
  const count = Number.isFinite(blocks)
    ? Math.max(1, Math.floor(blocks))
    : Math.max(1, Math.floor((Number(distanceKm) || 0) / 3));
  return { blocks: count, amount: Math.round(count * 50 * 100) / 100 };
};
