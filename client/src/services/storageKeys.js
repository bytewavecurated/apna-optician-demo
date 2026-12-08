/*
 * Every browser-storage key the app owns, in exactly ONE module.
 *
 * History: these were string literals scattered across seven files (api, auth,
 * cart, session watch, compare, dashboards). A rename meant greps and hope -
 * and two files already spelled the same key through different mechanisms.
 * The rebrand collapses that: import from here or do not touch storage.
 *
 * Values carry the apnaoptician prefix since the pre-launch brand completion
 * (Dec 2026). Renaming keys logs every browser out and empties guest carts;
 * that was SAFE before launch and is NOT safe after, so this file is also the
 * do-not-rename-after-launch marker.
 */
export const TOKEN_KEY = 'apnaoptician_token';
export const ROLE_KEY = 'apnaoptician_role';
export const USER_KEY = 'apnaoptician_user';
export const SESSION_EXPIRY_KEY = 'apnaoptician_session_expiry';
export const CART_KEY = 'apnaoptician_cart';
export const DESELECT_KEY = 'apnaoptician_cart_deselected';
export const COUPON_KEY = 'apnaoptician_coupon';
export const COMPARE_KEY = 'apnaoptician_compare';
export const RECENT_KEY = 'apnaoptician_recent_searches';
export const WISHLIST_KEY = 'apnaoptician_wishlist';

/*
 * Analytics-consent store (PostHog layer). A safe accessor because private
 * browsing makes localStorage THROW on set - consent state may live in memory
 * for the session instead of persisting; either way the default is silence
 * (no analytics) until a human says yes on the banner.
 */
export const CONSENT_KEY = 'apnaoptician_analytics_consent';
const memory = new Map();
export const CONSENT_STORAGE = {
  getItem(k) {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return memory.get(k) || null;
    }
  },
  setItem(k, v) {
    try {
      window.localStorage.setItem(k, v);
    } catch {
      memory.set(k, v);
    }
  },
};
