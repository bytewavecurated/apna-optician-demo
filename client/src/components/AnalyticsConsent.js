import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { analyticsConsent, initAnalytics, setAnalyticsConsent } from '../services/analytics';

/*
 * The PostHog permission ask. Shown once per browser, only when the owner has
 * enabled the key; dismissing is a NO, and the site changes nothing else.
 * Deliberately boring UI - this is a legal courtesy, not a dark pattern:
 * no pre-ticked boxes, no guilt copy, both buttons the same size.
 */
export default function AnalyticsConsent() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!process.env.REACT_APP_POSTHOG_KEY) return;
    if (analyticsConsent()) {
      initAnalytics();
      return;
    }
    try {
      if (!window.localStorage.getItem('apnaoptician_analytics_asked')) setVisible(true);
    } catch {
      /* private mode: ask once, remember in memory via the service */
      setVisible(true);
    }
  }, []);
  if (!visible) return null;
  const answer = (yes) => {
    try {
      window.localStorage.setItem('apnaoptician_analytics_asked', '1');
    } catch {
      /* */
    }
    setAnalyticsConsent(yes);
    setVisible(false);
  };
  return (
    <div
      role="region"
      aria-label="Analytics permission"
      style={{
        position: 'fixed',
        bottom: 14,
        left: '50%',
        transform: 'translateX(-50%)',
        width: 'min(680px, calc(100vw - 28px))',
        background: 'var(--surface, #fff)',
        border: '1px solid var(--border)',
        borderRadius: 14,
        boxShadow: '0 12px 34px rgba(14, 12, 28, 0.16)',
        padding: '14px 18px',
        zIndex: 60,
        display: 'flex',
        gap: 14,
        alignItems: 'center',
        flexWrap: 'wrap',
      }}
    >
      <p style={{ margin: 0, flex: '1 1 320px', fontSize: 13.5, color: 'var(--text-secondary)' }}>
        May we collect anonymous usage events (pages, checkout steps) to improve Apna Optician? No personal data, no
        cross-site tracking, off unless you say yes. See <Link to="/privacy">privacy policy</Link>.
      </p>
      <div style={{ display: 'flex', gap: 10 }}>
        <button className="btn btn-outline btn-sm" onClick={() => answer(false)}>
          No thanks
        </button>
        <button className="btn btn-primary btn-sm" onClick={() => answer(true)}>
          Allow analytics
        </button>
      </div>
    </div>
  );
}
