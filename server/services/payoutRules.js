/**
 * Who may ask for money, how much, and when.
 *
 * These are the rules an operator states once and then argues about on a support
 * call, so they live in one pure module with no database behind them: the route,
 * the admin page and the tests all read the same answer. Nothing here trusts the
 * client - a payout request is money leaving the business, and the limits are
 * enforced on the server because a form can be edited and an API can be called
 * with curl.
 */

/* A seller must clear this before any payout is considered. */
export const MIN_PAYOUT = 1000;
/* A single request may not exceed this. */
export const MAX_PAYOUT = 100000;
/* Nothing is paid out on a balance that is not real money. */
export const MIN_BALANCE = MIN_PAYOUT;

/**
 * Payout days by rank, counted from the day the request is raised.
 *
 * Rank is sales volume - the owner's rule - and no rank may wait longer than 15
 * days. The bands are here rather than in the route so the seller's screen and
 * the admin's queue cannot disagree about when something is due.
 */
export const RANK_PAYOUT_DAYS = Object.freeze({
  platinum: 3,
  gold: 5,
  silver: 7,
  bronze: 10,
  new: 15,
});

/** Which rank a sales figure earns. Thresholds are order value, in rupees. */
export const RANK_THRESHOLDS = Object.freeze([
  { rank: 'platinum', minSales: 500000 },
  { rank: 'gold', minSales: 200000 },
  { rank: 'silver', minSales: 75000 },
  { rank: 'bronze', minSales: 10000 },
]);

export const rankForSales = (totalSales) => {
  const sales = Number(totalSales) || 0;
  const hit = RANK_THRESHOLDS.find((t) => sales >= t.minSales);
  return hit ? hit.rank : 'new';
};

/** Days until this seller's payout is due. Never more than the 15-day cap. */
export const payoutDaysFor = (rank) => Math.min(RANK_PAYOUT_DAYS[rank] ?? RANK_PAYOUT_DAYS.new, 15);

/** When a request raised now becomes due for this seller. */
export const dueDateFor = (rank, from = new Date()) => {
  const days = payoutDaysFor(rank);
  const due = new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
  return due;
};

/**
 * Decide whether a request may be raised, and say exactly why not.
 *
 * `amount` is deliberately NOT taken from the caller in the product flow - the
 * seller asks for "everything I have" and the server derives the figure. It is
 * accepted here so the same function can validate a derived amount and reject a
 * forged one: negative, NaN, a string, an absurd number, or more than the balance.
 */
export const checkPayoutRequest = ({ amount, balance, verified = false, pendingRequest = false } = {}) => {
  const fail = (reason, message) => ({ ok: false, reason, message });

  if (!verified) {
    return fail('not-verified', 'Your account must be verified before a payout can be requested.');
  }
  if (pendingRequest) {
    return fail('already-pending', 'You already have a payout request in progress.');
  }

  const value = typeof amount === 'number' ? amount : Number(amount);
  if (!Number.isFinite(value)) return fail('not-a-number', 'The payout amount is not a number.');
  if (!Number.isInteger(Math.round(value * 100)) || value <= 0) {
    return fail('not-positive', 'A payout must be a positive amount.');
  }
  if (value < MIN_PAYOUT) {
    return fail('below-minimum', `The minimum payout is ₹${MIN_PAYOUT}.`);
  }
  if (value > MAX_PAYOUT) {
    return fail('above-maximum', `A single payout may not exceed ₹${MAX_PAYOUT}.`);
  }

  const available = Number(balance);
  if (!Number.isFinite(available) || available <= 0) {
    return fail('no-balance', 'There is nothing to pay out yet.');
  }
  if (value > available) {
    return fail('exceeds-balance', 'A payout cannot exceed the balance available.');
  }

  return { ok: true, amount: Math.round(value * 100) / 100 };
};

/* ── the status a request moves through ──────────────────────────────────── */
export const PAYOUT_STATUSES = Object.freeze(['requested', 'approved', 'processing', 'completed', 'rejected']);

/* A completed payout is terminal: it stays on the page, it does not disappear. */
const ALLOWED_TRANSITIONS = Object.freeze({
  requested: ['approved', 'rejected'],
  approved: ['processing', 'rejected'],
  processing: ['completed', 'rejected'],
  completed: [],
  rejected: [],
});

export const canTransition = (from, to) => Boolean(ALLOWED_TRANSITIONS[from]?.includes(to));

/**
 * Validate a seller's bank details.
 *
 * Cheap shape checks that catch the mistakes people actually make - a 9-digit
 * account number, an IFSC with no branch code, an account number pasted with
 * spaces - and refuse rather than store something that will fail at the bank two
 * weeks later, after the seller believes they have been paid.
 */
export const validateBankDetails = ({ accountNumber, ifsc, accountHolder, bankName } = {}) => {
  const errors = [];
  const account = String(accountNumber || '').replace(/\s+/g, '');
  const code = String(ifsc || '')
    .replace(/\s+/g, '')
    .toUpperCase();
  const holder = String(accountHolder || '').trim();
  const bank = String(bankName || '').trim();

  if (!/^\d{9,18}$/.test(account)) errors.push('Account number must be 9 to 18 digits.');
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(code)) errors.push('IFSC must be 11 characters, like HDFC0001234.');
  if (holder.length < 3) errors.push('Account holder name is required.');
  if (bank.length < 2) errors.push('Bank name is required.');

  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { accountNumber: account, ifsc: code, accountHolder: holder, bankName: bank } };
};

/* ── verification, for both a new account and a later change ─────────────── */
export const VERIFICATION_STATUSES = Object.freeze(['draft', 'pending', 'verified', 'rejected']);

/**
 * May this seller sell? Only once the account itself is verified.
 *
 * `isVerified` predates `verificationStatus` and is still the field several older
 * readers use, so either one being true counts - otherwise every seller who was
 * verified before this field existed would be locked out of their own shop.
 */
export const canSell = (seller = {}) => seller.verificationStatus === 'verified' || seller.isVerified === true;

/** May they change their bank details? Only after the account is verified. */
export const canEditBankDetails = (seller = {}) => canSell(seller);
