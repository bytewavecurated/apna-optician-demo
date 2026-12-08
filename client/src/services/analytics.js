/*
 * PostHog product analytics — OFF unless BOTH the key exists AND the visitor
 * has explicitly granted consent on the first-visit banner. No autocapture:
 * the platform measures the events listed below, defined in code, not every
 * click on the page. Reset is honored: declining later opts out and clears
 * the local id. (DPDP posture: analytics is a convenience to us and a
 * choice for the visitor; the storefront works identically either way.)
 */
import posthog from 'posthog-js';
import { CONSENT_KEY, CONSENT_STORAGE } from './storageKeys';

const KEY = process.env.REACT_APP_POSTHOG_KEY || '';
const HOST = process.env.REACT_APP_POSTHOG_HOST || 'https://us.i.posthog.com';

let live = false;

export const analyticsConsent = () => {
  try {
    return CONSENT_STORAGE.getItem(CONSENT_KEY) === 'granted';
  } catch {
    return false;
  }
};

export const setAnalyticsConsent = (granted) => {
  try {
    CONSENT_STORAGE.setItem(CONSENT_KEY, granted ? 'granted' : 'denied');
  } catch {
    /* private mode: the answer stays in memory for this session only */
  }
  if (granted) initAnalytics();
  else if (live) {
    posthog.opt_out_caching();
    posthog.reset();
    live = false;
  }
};

export function initAnalytics() {
  if (!KEY || live || !analyticsConsent()) return;
  live = true;
  posthog.init(KEY, {
    api_host: HOST,
    autocapture: false,
    capture_pageview: true,
    persistence: 'localStorage+',
    person_profiles: 'identified_only',
    disable_session_recording: true,
  });
}

export const analyticsTrack = (event, props = {}) => {
  if (live) {
    try {
      posthog.capture(event, props);
    } catch {
      /* telemetry must never break a checkout */
    }
  }
};

export const analyticsIdentify = (id, traits = {}) => {
  if (live) {
    try {
      posthog.identify(String(id), traits);
    } catch {
      /* */
    }
  }
};
