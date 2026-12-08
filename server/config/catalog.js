/**
 * What the public catalogue is allowed to show.
 *
 * The predicate was a local `const` inside routes/product.js; the banner offer
 * pages need exactly the same gate (an offer must never surface an unverified
 * or deactivated listing that the browse grid hides), so it lives here once and
 * both import it. A second hand-written copy is how the storefront and the
 * offer page end up disagreeing about what is for sale.
 */
export const VISIBLE_PRODUCTS = { isActive: true, verificationStatus: 'verified' };
