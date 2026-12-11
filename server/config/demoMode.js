/**
 * DEMO MODE — the one switch that turns this clone into a no-second-factor
 * sandbox.
 *
 * This repository is a demonstration copy of the storefront. It exists so the
 * owner and testers can walk every console (customer, admin, seller, staff,
 * executive, manufacturer, delivery partner) with seeded accounts and no mail
 * server, no authenticator app and no SMS vendor.
 *
 * What demo mode does:
 *   - sign-in never issues a second factor: password (or the seeded demo
 *     account) is enough, for every role;
 *   - an enrolled authenticator is not demanded;
 *   - the seeded demo consoles are never refused for being "public demo"
 *     identities.
 *
 * What it does NOT do: it does not remove role checks. Admin pages still
 * require the admin role, seller pages still require a seller, and every
 * mutating route keeps its authorization gate. Demo mode removes the SECOND
 * FACTOR, not the authorization model - otherwise the clone would stop being a
 * faithful copy of the product and start lying about how it behaves.
 *
 * Default is OFF when the variable is unset, deliberately: the verification
 * harness and CI must keep exercising the real second-factor contracts (that
 * is how this clone stays a faithful copy rather than a fork that quietly
 * drifts). The demo environment template ships `DEMO_MODE=true`, so
 * `cp server/.env.example server/.env` is all it takes to switch it on.
 */
const truthy = (value) =>
  ['1', 'true', 'yes', 'on'].includes(
    String(value ?? '')
      .trim()
      .toLowerCase()
  );

const falsy = (value) =>
  ['0', 'false', 'no', 'off'].includes(
    String(value ?? '')
      .trim()
      .toLowerCase()
  );

export const isDemoMode = () => {
  const raw = process.env.DEMO_MODE;
  if (raw === undefined || String(raw).trim() === '') return false;
  if (falsy(raw)) return false;
  return truthy(raw);
};

/**
 * Keep the second factor ON in the demo, for one role or all of them.
 *
 * The clone's default is "no OTP anywhere" so a tester can walk the consoles
 * without a mail server. That is the wrong default when the thing you want to
 * demonstrate IS the OTP screen: `DEMO_REQUIRE_OTP=true` puts it back, and the
 * code is shown on the page because a free host cannot open an outbound SMTP
 * port (Render blocks 25/465/587) and this clone has no HTTP mail provider.
 *
 * It is still a demo: the code is on screen, so it proves the flow and protects
 * nothing. Never enable this on anything holding real accounts.
 */
export const demoOtpRequired = () => isDemoMode() && truthy(process.env.DEMO_REQUIRE_OTP);

/**
 * The demo's escape hatch for a forgotten administrator password.
 *
 * Free hosts have no shell, so `scripts/reset_operator.mjs` cannot be run on
 * one. Setting DEMO_ADMIN_RESET_PASSWORD=<new password> and redeploying sets it
 * at boot for the account named in BOOTSTRAP_ADMIN_EMAIL (or ADMIN_EMAIL), then
 * says so in the log and asks you to remove the variable.
 *
 * DEMO_MODE only. On a real deployment the same convenience would be a
 * permanent backdoor in an environment file.
 */
export const demoAdminReset = () => {
  if (!isDemoMode()) return null;
  const password = String(process.env.DEMO_ADMIN_RESET_PASSWORD || '');
  const email = String(process.env.BOOTSTRAP_ADMIN_EMAIL || process.env.ADMIN_EMAIL || '')
    .trim()
    .toLowerCase();
  if (!password || !email) return null;
  return { email, password };
};
