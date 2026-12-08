import React, { useEffect, useMemo, useState } from 'react';
import { admin as adminApi } from '../../services/api';
import toast from 'react-hot-toast';
import BackButton from '../../components/BackButton';

/*
 * Threat Watch — who is trying the doors, and the levers on them.
 *
 * One honest frame for the whole page: the signals are the server's own
 * security events (signature failures, injection guards, recon storms,
 * honeypots, limiter storms) correlated per address, with automatic blocking
 * past policy thresholds and manual block/lift for humans. The data kept is
 * what any access log already holds — address, path, user-agent, timestamps,
 * counts — aggregated so it can be acted on; there is no keystroke capture,
 * no fingerprinting, no geolocation guessing. Legal duties (retention limits,
 * breach reporting, contacting providers) belong to the owner, and the page
 * says so instead of pretending the software decides it.
 */
const SEVS = [
  ['any', 'Any severity'],
  ['high', 'High'],
  ['medium', 'Medium'],
  ['low', 'Low'],
];
const sevClass = (s) => (s === 'high' ? 'badge badge-danger' : s === 'medium' ? 'badge badge-warning' : 'badge');

export default function ThreatWatch() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [sev, setSev] = useState('any');
  const [blocked, setBlocked] = useState('any');
  const [busy, setBusy] = useState('');

  const load = () => {
    setLoading(true);
    adminApi
      .threatWatch({ q, sev, blocked })
      .then((r) => setData(r.data))
      .catch((e) => toast.error(e.response?.data?.message || 'Could not load threat data'))
      .finally(() => setLoading(false));
  };
  useEffect(load, [sev, blocked]);

  const act = async (ip, kind) => {
    setBusy(`${ip}:${kind}`);
    try {
      const fn = kind === 'block' ? adminApi.threatBlock : adminApi.threatUnblock;
      const r = await fn({ ip, reason: 'manual from Threat Watch' });
      toast.success(r.data.message || 'Done');
      load();
    } catch (e) {
      toast.error(e.response?.data?.message || 'Action failed');
    } finally {
      setBusy('');
    }
  };

  const stats = data?.stats || {};
  const policy = stats.policy || {};
  const events = data?.events || [];
  const filteredRows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle
      ? events.filter((e) => `${e.ip} ${e.kind} ${(e.samplePaths || []).join(' ')}`.toLowerCase().includes(needle))
      : events;
  }, [events, q]);

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg-primary)' }}>
      <div className="container page-wrapper" style={{ width: '100%' }}>
        <BackButton />
        <span className="eyebrow">Security operations</span>
        <h1 style={{ fontSize: '26px', fontWeight: 700, margin: '6px 0 4px' }}>Threat watch</h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: 14, maxWidth: '72ch', margin: '0 0 22px' }}>
          Automated attacks against the platform, correlated per source address. Past the policy threshold an address is
          blocked by itself (a real admin session always passes, so you can never be locked out by your own tripwire);
          below it, you can block or lift by hand. Records contain addresses, paths, user-agents and timings — the facts
          the access log already holds — kept for tracing, not for watching people. If a block should become a report
          (police, ISP, CERT-In), this page is the evidence printout; the judgement call stays yours.
        </p>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
            gap: 12,
            marginBottom: 22,
          }}
        >
          {[
            ['High marks (24h)', stats.since24h?.high ?? 0, 'var(--danger)'],
            ['Medium (24h)', stats.since24h?.medium ?? 0, 'var(--warning)'],
            ['Blocked now', stats.blockedNow ?? 0, 'var(--petrol)'],
            [
              'Window / threshold',
              `${Math.round((policy.windowMs || 300000) / 60000)}m · ${policy.threshold ?? 25}`,
              'var(--text-secondary)',
            ],
          ].map(([k, v, c]) => (
            <div key={k} className="card" style={{ padding: 16 }}>
              <div style={{ fontSize: 11.5, color: 'var(--text-light)' }}>{k}</div>
              <div className="kpi-num" style={{ fontSize: 20, marginTop: 4, fontWeight: 600, color: c }}>
                {String(v)}
              </div>
            </div>
          ))}
        </div>

        {(stats.top || []).length > 0 && (
          <div className="card" style={{ padding: 18, marginBottom: 18 }}>
            <h2 style={{ fontSize: 14.5, margin: '0 0 10px' }}>Busiest sources (24h)</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 10 }}>
              {stats.top.map((t) => (
                <div
                  key={t.ip}
                  style={{
                    border: '1px solid var(--border-light)',
                    borderRadius: 12,
                    padding: '10px 12px',
                    background: t.blocked ? 'rgba(36,75,98,0.07)' : '#fff',
                  }}
                >
                  <div className="kpi-num" style={{ fontWeight: 600, fontSize: 13 }}>
                    {t.ip}{' '}
                    {t.blocked && (
                      <span className="badge badge-warning" style={{ marginLeft: 6 }}>
                        blocked
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                    {t.marks} marks · {t.kinds.slice(0, 3).join(', ')}
                    {t.kinds.length > 3 ? '…' : ''}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 2 }}>
                    {new Date(t.last).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="card" style={{ padding: 18, marginBottom: 18 }}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              className="input"
              placeholder="Search address or kind…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              style={{ maxWidth: 280 }}
            />
            <div className="faq2-chips" style={{ margin: 0 }}>
              {SEVS.map(([v, l]) => (
                <button key={v} className={`faq2-chip ${sev === v ? 'on' : ''}`} onClick={() => setSev(v)}>
                  {l}
                </button>
              ))}
            </div>
            <div className="faq2-chips" style={{ margin: 0 }}>
              {[
                ['any', 'Any state'],
                ['yes', 'Blocked'],
                ['no', 'Watching'],
              ].map(([v, l]) => (
                <button key={v} className={`faq2-chip ${blocked === v ? 'on' : ''}`} onClick={() => setBlocked(v)}>
                  {l}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <div style={{ padding: 60, textAlign: 'center' }}>
            <div className="spinner" />
          </div>
        ) : (
          <div className="card" style={{ overflowX: 'auto' }}>
            {filteredRows.length === 0 ? (
              <div style={{ padding: 36, textAlign: 'center', color: 'var(--text-secondary)' }}>
                No recorded attempts match. Quiet is the correct default — this page fills up when something decides to
                try.
              </div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr>
                    {['Address', 'Kind', 'Sev', 'Hits', 'Sample paths', 'Last seen', 'State', ''].map((h) => (
                      <th
                        key={h}
                        style={{
                          textAlign: 'left',
                          padding: 12,
                          borderBottom: '1px solid var(--border)',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((r) => (
                    <tr key={`${r.ip}:${r.kind}`}>
                      <td className="kpi-num" style={{ padding: 12, borderBottom: '1px solid var(--border-light)' }}>
                        {r.ip}
                      </td>
                      <td style={{ padding: 12, borderBottom: '1px solid var(--border-light)' }}>{r.kind}</td>
                      <td style={{ padding: 12, borderBottom: '1px solid var(--border-light)' }}>
                        <span className={sevClass(r.severity)}>{r.severity}</span>
                      </td>
                      <td className="kpi-num" style={{ padding: 12, borderBottom: '1px solid var(--border-light)' }}>
                        {r.count}
                      </td>
                      <td
                        style={{
                          padding: 12,
                          borderBottom: '1px solid var(--border-light)',
                          color: 'var(--text-secondary)',
                          maxWidth: 260,
                        }}
                      >
                        <div
                          className="mono-sub"
                          style={{ fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                        >
                          {(r.samplePaths || []).slice(0, 3).join(' · ') || '—'}
                        </div>
                      </td>
                      <td
                        style={{
                          padding: 12,
                          borderBottom: '1px solid var(--border-light)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {new Date(r.lastAt).toLocaleString()}
                      </td>
                      <td style={{ padding: 12, borderBottom: '1px solid var(--border-light)' }}>
                        {r.blocked ? (
                          <span className="badge badge-danger">blocked</span>
                        ) : (
                          <span className="badge badge-success">watching</span>
                        )}
                      </td>
                      <td style={{ padding: 12, borderBottom: '1px solid var(--border-light)', whiteSpace: 'nowrap' }}>
                        {r.blocked ? (
                          <button
                            className="btn btn-outline btn-sm"
                            disabled={!!busy}
                            onClick={() => act(r.ip, 'unblock')}
                          >
                            Lift
                          </button>
                        ) : (
                          <button
                            className="btn btn-outline btn-sm"
                            disabled={!!busy}
                            onClick={() => act(r.ip, 'block')}
                          >
                            Block now
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        <p style={{ marginTop: 18, fontSize: 12.5, color: 'var(--text-light)', maxWidth: '78ch' }}>
          Scope note: application-level signals only. Infrastructure hardening (container privileges, patch levels, DNS
          exposure, SSH) is guarded by the deployment files and the runbook, not by anything that would appear here.
        </p>
      </div>
    </div>
  );
}
