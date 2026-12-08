import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { admin as adminApi } from '../../services/api';
import toast from 'react-hot-toast';
import BackButton from '../../components/BackButton';

/*
 * Minor governance — the DPDP-facing register of every account under 18, with
 * the controls a compliance review actually needs: search across names and
 * emails, band + consent-state filters, spend/name/recency sort, and the live
 * policy the server is enforcing (never hardcoded here — the page reads it).
 */
const BANDS = [
  ['any', 'All bands'],
  ['minor', '13 – 17'],
  ['under13', 'Under 13'],
];
const CONSENTS = [
  ['any', 'Any consent'],
  ['missing', 'Missing'],
  ['expired', 'Expired'],
  ['fresh', 'Valid'],
];
const SORTS = [
  ['recent', 'Newest first'],
  ['spend', 'Spend today'],
  ['name', 'Name A–Z'],
];
const consentBadge = (st) =>
  st === 'fresh'
    ? ['badge badge-success', 'valid']
    : st === 'expired'
      ? ['badge badge-warning', 'renew needed']
      : ['badge badge-danger', 'missing'];

export default function MinorGovernance() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [band, setBand] = useState('any');
  const [consent, setConsent] = useState('any');
  const [sort, setSort] = useState('recent');

  const load = () => {
    setLoading(true);
    adminApi
      .governanceMinors({ q, band, consent, sort })
      .then((r) => setData(r.data))
      .catch((e) => toast.error(e.response?.data?.message || 'Could not load governance'))
      .finally(() => setLoading(false));
  };
  useEffect(load, [band, consent, sort]); // q triggers on Enter/button, not keystroke storms

  const s = data?.summary || {};
  const policy = data?.policy || {};
  const rows = data?.minors || [];
  const bandLabel = useMemo(() => ({ minor: '13–17 · guardian rules', under13: 'under 13 · cannot order' }), []);

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg-primary)' }}>
      <div className="container page-wrapper" style={{ width: '100%' }}>
        <BackButton />
        <span className="eyebrow">Governance</span>
        <h1 style={{ fontSize: '26px', fontWeight: 700, margin: '6px 0 4px' }}>Accounts under 18</h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: 14, margin: '0 0 22px', maxWidth: '68ch' }}>
          Every minor account, its guardian-consent record, its activity, and the exact protections applied — read live
          from the same policy the ordering gates enforce.
        </p>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
            gap: 12,
            marginBottom: 22,
          }}
        >
          {[
            ['Minor accounts', s.total ?? '—'],
            ['Consent missing', s.missingConsent ?? '—'],
            ['Consent expired', s.expired ?? '—'],
            ['Ordered today', s.orderedToday ?? '—'],
          ].map(([k, v]) => (
            <div key={k} className="card" style={{ padding: 16 }}>
              <div style={{ fontSize: 11.5, color: 'var(--text-light)' }}>{k}</div>
              <div className="kpi-num" style={{ fontSize: 21, marginTop: 4, fontWeight: 600 }}>
                {v}
              </div>
            </div>
          ))}
        </div>

        <div className="card" style={{ padding: 18, marginBottom: 18 }}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              className="input"
              placeholder="Search name or email…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && load()}
              style={{ maxWidth: 280 }}
            />
            <div className="faq2-chips" style={{ margin: 0 }}>
              {BANDS.map(([v, l]) => (
                <button key={v} className={`faq2-chip ${band === v ? 'on' : ''}`} onClick={() => setBand(v)}>
                  {l}
                </button>
              ))}
            </div>
            <div className="faq2-chips" style={{ margin: 0 }}>
              {CONSENTS.map(([v, l]) => (
                <button key={v} className={`faq2-chip ${consent === v ? 'on' : ''}`} onClick={() => setConsent(v)}>
                  {l}
                </button>
              ))}
            </div>
            <select
              className="input"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              style={{ marginLeft: 'auto', maxWidth: 160 }}
            >
              {SORTS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <div style={{ padding: 60, textAlign: 'center' }}>
            <div className="spinner" />
          </div>
        ) : (
          <div className="card" style={{ overflowX: 'auto' }}>
            {rows.length === 0 ? (
              <div style={{ padding: 36, textAlign: 'center', color: 'var(--text-secondary)' }}>
                No accounts match these filters. {Object.keys(policy).length ? '' : 'Loading policy…'}
              </div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
                <thead>
                  <tr>
                    {['Account', 'Age band', 'Guardian consent', 'Spent today', 'Since', 'Standing'].map((h) => (
                      <th key={h} style={{ textAlign: 'left', padding: 12, borderBottom: '1px solid var(--border)' }}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((m) => {
                    const [cls, label] = consentBadge(m.consentState);
                    return (
                      <tr key={m.id}>
                        <td style={{ padding: 12, borderBottom: '1px solid var(--border-light)' }}>
                          <Link
                            to={`/admin/users/${m.id}`}
                            style={{ fontWeight: 600, color: 'var(--text-primary)', textDecoration: 'none' }}
                          >
                            {m.name}
                          </Link>
                          <div className="mono-sub" style={{ color: 'var(--text-light)', fontSize: 11.5 }}>
                            {m.email}
                          </div>
                        </td>
                        <td style={{ padding: 12, borderBottom: '1px solid var(--border-light)' }}>
                          {bandLabel[m.band] || m.band}
                        </td>
                        <td style={{ padding: 12, borderBottom: '1px solid var(--border-light)' }}>
                          {m.consent ? (
                            <span className={cls}>
                              {label}
                              {m.consentState === 'fresh' ? ` · ${m.consent.ageDays}d` : ''}
                            </span>
                          ) : (
                            <span className={cls}>{label}</span>
                          )}
                          {m.consent?.channel && (
                            <div style={{ fontSize: 11, color: 'var(--text-light)' }}>
                              {m.consent.guardian} via {m.consent.channel}
                            </div>
                          )}
                        </td>
                        <td className="kpi-num" style={{ padding: 12, borderBottom: '1px solid var(--border-light)' }}>
                          ₹{m.todaySpend}
                        </td>
                        <td
                          style={{
                            padding: 12,
                            borderBottom: '1px solid var(--border-light)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {m.joinedAt ? new Date(m.joinedAt).toLocaleDateString() : '—'}
                        </td>
                        <td
                          style={{
                            padding: 12,
                            borderBottom: '1px solid var(--border-light)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {m.band === 'under13'
                            ? 'ordering blocked'
                            : m.consentState === 'missing'
                              ? 'awaiting consent'
                              : m.consentState === 'expired'
                                ? 're-consent required'
                                : 'capped, protected'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        <div className="card" style={{ padding: 20, marginTop: 22 }}>
          <h2 style={{ fontSize: 15, margin: '0 0 10px' }}>Policy in force (server-side, live)</h2>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
              gap: 12,
              fontSize: 13,
            }}
          >
            {[
              ['Daily order cap', policy.minorDailySpendLimit ? `₹${policy.minorDailySpendLimit}` : '—'],
              [
                'Consent validity',
                policy.consentValidDays ? `${policy.consentValidDays} days, then re-collected` : '—',
              ],
              ['Under-13 signups', policy.under13SignupAllowed ? 'allowed (review!)' : 'refused at sign-up'],
              [
                'Contact lenses (minors)',
                policy.contactLensForMinors ? 'orderable (review!)' : 'blocked — medical device',
              ],
              ['Marketing (minors)', policy.marketingForMinors ? 'on (review!)' : 'off at account level'],
              ['Face analysis (minors)', policy.biometricsForMinors ? 'on (review!)' : 'blocked'],
            ].map(([k, v]) => (
              <div key={k}>
                <div style={{ color: 'var(--text-light)', fontSize: 11.5 }}>{k}</div>
                <div style={{ fontWeight: 600, marginTop: 2 }}>{v}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
