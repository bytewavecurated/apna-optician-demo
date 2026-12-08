import * as Sentry from '@sentry/react';

/*
 * Sentry wiring (owner integration batch). One rule: NOTHING loads, and no
 * remote endpoint is ever contacted, unless the owner has put a DSN in the
 * environment. With REACT_APP_SENTRY_DSN unset this file initializes nothing
 * and the app behaves exactly as before.
 *
 * sendDefaultPii stays OFF: what reaches Sentry is stack traces, routes and
 * request shapes - never names, emails, phone numbers or order payloads. The
 * error surfaces already scrub user data before display, and this layer
 * inherits that posture.
 */
const DSN = process.env.REACT_APP_SENTRY_DSN || '';

let ready = false;

export function initSentry() {
  if (!DSN || ready) return;
  ready = true;
  Sentry.init({
    dsn: DSN,
    environment: process.env.REACT_APP_APP_ENV || process.env.NODE_ENV || 'development',
    release: process.env.REACT_APP_RELEASE || undefined,
    tracesSampleRate: Number(process.env.REACT_APP_SENTRY_TRACES || 0),
    sendDefaultPii: false,
  });
}

export const sentryCapturedError = (error, context = {}) => {
  if (ready) Sentry.captureException(error, context);
};

export default { initSentry, sentryCapturedError };
