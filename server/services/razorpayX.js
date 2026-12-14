/**
 * RazorpayX payouts.
 *
 * RazorpayX is a different product from the payment gateway: the same account,
 * a separate API surface for moving money out to a bank account. It needs its own
 * activation, its own keys, and a "fund account" per payee - you cannot pay a raw
 * account number, you pay a contact that owns a fund account.
 *
 * So this file does three things and refuses to pretend about the rest:
 *   1. find or create a RazorpayX contact for a seller,
 *   2. attach their bank account as a fund account,
 *   3. create the payout and read its status back.
 *
 * Everything is inert without credentials: a demo, a laptop, or a live site whose
 * RazorpayX application is still pending all take the same path - the payout is
 * recorded, and the admin is told the transfer was not attempted.
 */
const BASE = 'https://api.razorpay.com/v1';

const keyId = () => String(process.env.RAZORPAYX_KEY_ID || process.env.RAZORPAY_KEY_ID || '').trim();
const keySecret = () => String(process.env.RAZORPAYX_KEY_SECRET || process.env.RAZORPAY_KEY_SECRET || '').trim();
const accountNumber = () => String(process.env.RAZORPAYX_ACCOUNT_NUMBER || '').trim();

export const isRazorpayXConfigured = () => Boolean(keyId() && keySecret() && accountNumber());

const auth = () => `Basic ${Buffer.from(`${keyId()}:${keySecret()}`).toString('base64')}`;

const call = async (path, { method = 'GET', body } = {}) => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    signal: AbortSignal.timeout(20000),
    headers: {
      Authorization: auth(),
      'Content-Type': 'application/json',
      ...(body ? { 'X-Payout-Idempotency': body.idempotencyKey } : {}),
    },
    ...(body ? { body: JSON.stringify(body.payload) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      `razorpayx ${res.status}: ${String(data?.error?.description || data?.message || '').slice(0, 180)}`
    );
  }
  return data;
};

/** A contact is RazorpayX's payee. One per seller; reused across payouts. */
export const upsertContact = async ({ sellerId, name, email, phone }) => {
  if (!isRazorpayXConfigured()) return { ok: false, reason: 'razorpayx-unconfigured' };
  try {
    const contact = await call('/contacts', {
      method: 'POST',
      body: {
        idempotencyKey: `contact-${sellerId}`,
        payload: {
          name: String(name || 'Seller').slice(0, 60),
          email: String(email || '').slice(0, 120),
          contact: String(phone || '').slice(0, 15),
          type: 'vendor',
          reference_id: String(sellerId),
        },
      },
    });
    return { ok: true, contactId: contact.id };
  } catch (error) {
    return { ok: false, reason: 'contact-failed', error: String(error.message).slice(0, 200) };
  }
};

/** The bank account, as a fund account owned by that contact. */
export const createFundAccount = async ({ contactId, accountHolder, accountNumber: acct, ifsc }) => {
  if (!isRazorpayXConfigured()) return { ok: false, reason: 'razorpayx-unconfigured' };
  try {
    const fund = await call('/fund_accounts', {
      method: 'POST',
      body: {
        idempotencyKey: `fund-${contactId}-${String(acct).slice(-4)}`,
        payload: {
          contact_id: contactId,
          account_type: 'bank_account',
          bank_account: { name: accountHolder, ifsc, account_number: acct },
        },
      },
    });
    return { ok: true, fundAccountId: fund.id };
  } catch (error) {
    return { ok: false, reason: 'fund-account-failed', error: String(error.message).slice(0, 200) };
  }
};

/**
 * Move the money.
 *
 * The idempotency key is the payout's own id, so a retry after a timeout cannot
 * pay a seller twice - which is the single most expensive mistake this file could
 * make.
 */
export const createPayout = async ({ payoutId, fundAccountId, amount, narration }) => {
  if (!isRazorpayXConfigured()) return { ok: false, reason: 'razorpayx-unconfigured' };
  try {
    const payout = await call('/payouts', {
      method: 'POST',
      body: {
        idempotencyKey: `payout-${payoutId}`,
        payload: {
          account_number: accountNumber(),
          fund_account_id: fundAccountId,
          amount: Math.round(Number(amount) * 100), // paise
          currency: 'INR',
          mode: 'IMPS',
          purpose: 'payout',
          queue_if_low_balance: true,
          reference_id: String(payoutId),
          narration: String(narration || 'Apna Optician payout').slice(0, 30),
        },
      },
    });
    return { ok: true, payoutId: payout.id, status: payout.status, utr: payout.utr || null };
  } catch (error) {
    return { ok: false, reason: 'payout-failed', error: String(error.message).slice(0, 200) };
  }
};

/** Read a payout back, so the admin page shows RazorpayX's status, not ours. */
export const getPayout = async (razorpayPayoutId) => {
  if (!isRazorpayXConfigured()) return { ok: false, reason: 'razorpayx-unconfigured' };
  try {
    const payout = await call(`/payouts/${encodeURIComponent(razorpayPayoutId)}`);
    return { ok: true, status: payout.status, utr: payout.utr || null, amount: (payout.amount || 0) / 100 };
  } catch (error) {
    return { ok: false, reason: 'read-failed', error: String(error.message).slice(0, 200) };
  }
};
