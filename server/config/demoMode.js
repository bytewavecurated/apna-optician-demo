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
