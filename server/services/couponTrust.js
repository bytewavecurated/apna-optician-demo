/**
 * The single place that decides what a coupon's cancellation history MEANS.
 *
 * Policy (attack 30 - coupon-then-refund loops): releasing a coupon when an
 * order dies is a CUSTOMER RIGHT (no hostage rule) - but the same door lets a
 * script redeem, cancel, redeem, cancel. A user is blocked from a code after
 * COUPON_MISUSE_LIMIT (default 2) released redemptions; current, unredeemed
 * history never counts against them. routes/coupon.js (the validate door)
 * and routes/order.js (the checkout door) consult this SAME function, so a
 * code can never be 'valid' at one gate and refused at the other.
 */
const LIMIT = () => {
  const n = Number.parseInt(process.env.COUPON_MISUSE_LIMIT || '2', 10);
  return Number.isFinite(n) && n >= 1 ? n : 2;
};

export const couponMisuseVerdict = (coupon, userId) => {
  const rows = (coupon?.revoked || []).filter((r) => String(r.user || '') === String(userId));
  const limit = LIMIT();
  if (rows.length >= limit) {
    return {
      blocked: true,
      count: rows.length,
      limit,
      message: `This coupon has been released from ${rows.length} cancelled orders on your account and is locked. Contact support if those cancellations were not yours.`,
    };
  }
  return { blocked: false, count: rows.length, limit };
};
