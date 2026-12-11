import React, { useCallback, useEffect, useState } from 'react';
import { FiRefreshCw, FiSearch, FiChevronLeft, FiChevronRight } from 'react-icons/fi';
import { admin as adminApi } from '../../services/api';
import { toastError } from '../../services/errors.js';

/*
 * Sign-in audit.
 *
 * Answers, for every console at once, the questions an operator actually asks
 * after something looks wrong: did this person get in, from where, when, and
 * how long did we make them wait. The rows come from one middleware on the
 * server rather than from each route, so the list is complete by construction -
 * a console added next quarter shows up here without anyone remembering to add
 * it.
 *
 * The page is a table with four filters and a summary strip; nothing here writes
 * anything, which is why there is no confirmation dialogue anywhere.
 */

const ROLE_LABEL = {
  customer: 'Customer',
  admin: 'Admin',
  seller: 'Seller',
  staff: 'Staff',
  executive: 'Executive',
  deliveryPartner: 'Delivery partner',
  manufacturer: 'Manufacturer',
  manufacturerSeller: 'Retailer',
  unknown: 'Unknown',
};

const ACTION_LABEL = {
  password: 'Password',
  otp_request: 'OTP sent',
  otp_verify: 'OTP checked',
  reset_request: 'Reset',
};

const OUTCOME_STYLE = {
  success: { background: 'var(--success-light)', color: 'var(--success)' },
  failure: { background: 'var(--danger-light, #fdeaea)', color: 'var(--danger)' },
  locked: { background: 'var(--warning-light)', color: 'var(--warning)' },
  throttled: { background: 'var(--warning-light)', color: 'var(--warning)' },
};

const when = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
};

const AuthEvents = () => {
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ total: 0, page: 1, pages: 1, limit: 50 });
  const [summary, setSummary] = useState({ byRole: [], byOutcome: [], last24h: 0 });
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ role: '', outcome: '', action: '', search: '', page: 1 });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page: filters.page, limit: 50 };
      ['role', 'outcome', 'action', 'search'].forEach((k) => {
        if (filters[k]) params[k] = filters[k];
      });
      const res = await adminApi.getAuthEvents(params);
      setRows(res.data?.events || []);
      setMeta(res.data?.pagination || { total: 0, page: 1, pages: 1, limit: 50 });
      setSummary(res.data?.summary || { byRole: [], byOutcome: [], last24h: 0 });
    } catch (error) {
      toastError(error, 'Could not load the sign-in audit.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  const set = (key, value) => setFilters((f) => ({ ...f, [key]: value, page: 1 }));

  const stat = (label, value, tone) => (
    <div
      key={label}
      style={{
        flex: '1 1 150px',
        minWidth: 150,
        background: 'var(--bg-white)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius)',
        padding: 'var(--card-pad)',
      }}
    >
      <div style={{ fontSize: 11.5, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--text-light)' }}>
        {label}
      </div>
      <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6, color: tone || 'var(--text-primary)' }}>{value}</div>
    </div>
  );

  const outcomeCount = (name) => summary.byOutcome.find((o) => o.outcome === name)?.count || 0;

  return (
    <div className="container page-wrapper">
      <div
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}
      >
        <div>
          <span className="eyebrow">Security</span>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: '4px 0 2px' }}>Sign-in audit</h1>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', margin: 0 }}>
            Every password step, OTP request and OTP check, for every console.
          </p>
        </div>
        <button className="btn btn-outline" onClick={load} disabled={loading}>
          <FiRefreshCw size={15} style={{ marginRight: 6 }} /> Refresh
        </button>
      </div>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', margin: '18px 0 20px' }}>
        {stat('Total recorded', meta.total)}
        {stat('Last 24 hours', summary.last24h)}
        {stat('Successful', outcomeCount('success'), 'var(--success)')}
        {stat('Failed', outcomeCount('failure'), 'var(--danger)')}
        {stat('Locked / throttled', outcomeCount('locked') + outcomeCount('throttled'), 'var(--warning)')}
      </div>

      <div
        className="card"
        style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 16 }}
      >
        <div style={{ position: 'relative', flex: '1 1 240px', minWidth: 200 }}>
          <FiSearch
            style={{
              position: 'absolute',
              left: 12,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-light)',
            }}
          />
          <input
            className="input"
            style={{ paddingLeft: 36 }}
            placeholder="Search by email…"
            value={filters.search}
            onChange={(e) => set('search', e.target.value)}
          />
        </div>
        <select
          className="input"
          style={{ flex: '0 1 170px' }}
          value={filters.role}
          onChange={(e) => set('role', e.target.value)}
        >
          <option value="">All consoles</option>
          {Object.entries(ROLE_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select
          className="input"
          style={{ flex: '0 1 150px' }}
          value={filters.outcome}
          onChange={(e) => set('outcome', e.target.value)}
        >
          <option value="">Any outcome</option>
          <option value="success">Success</option>
          <option value="failure">Failure</option>
          <option value="locked">Locked</option>
          <option value="throttled">Throttled</option>
        </select>
        <select
          className="input"
          style={{ flex: '0 1 160px' }}
          value={filters.action}
          onChange={(e) => set('action', e.target.value)}
        >
          <option value="">Any step</option>
          {Object.entries(ACTION_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>

      <div className="card card-flush" style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--text-light)', fontSize: 11.5, letterSpacing: '.05em' }}>
              {['When', 'Console', 'Account', 'Step', 'Outcome', 'Took', 'From'].map((h) => (
                <th
                  key={h}
                  style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' }}
                >
                  {h.toUpperCase()}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} style={{ padding: 26, textAlign: 'center', color: 'var(--text-secondary)' }}>
                  Reading the audit…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ padding: 26, textAlign: 'center', color: 'var(--text-secondary)' }}>
                  Nothing recorded yet. Attempts appear here the moment anyone signs in.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r._id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td
                    style={{
                      padding: '11px 14px',
                      whiteSpace: 'nowrap',
                      fontFamily: 'var(--font-mono)',
                      fontSize: 12.5,
                    }}
                  >
                    {when(r.at)}
                  </td>
                  <td style={{ padding: '11px 14px' }}>{ROLE_LABEL[r.role] || r.role}</td>
                  <td style={{ padding: '11px 14px', wordBreak: 'break-all' }}>{r.email || '—'}</td>
                  <td style={{ padding: '11px 14px' }}>{ACTION_LABEL[r.action] || r.action}</td>
                  <td style={{ padding: '11px 14px' }}>
                    <span
                      style={{
                        ...(OUTCOME_STYLE[r.outcome] || {}),
                        padding: '3px 9px',
                        borderRadius: 999,
                        fontSize: 11.5,
                        fontWeight: 700,
                        textTransform: 'capitalize',
                      }}
                    >
                      {r.outcome}
                    </span>
                  </td>
                  <td style={{ padding: '11px 14px', fontFamily: 'var(--font-mono)', fontSize: 12.5 }}>
                    {r.ms ? `${r.ms} ms` : '—'}
                  </td>
                  <td style={{ padding: '11px 14px', color: 'var(--text-secondary)', fontSize: 12.5 }}>
                    {r.ip || '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 }}>
        <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
          {meta.total === 0 ? 'No rows' : `Page ${meta.page} of ${meta.pages} · ${meta.total} recorded`}
        </span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className="btn btn-outline"
            disabled={meta.page <= 1 || loading}
            onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}
          >
            <FiChevronLeft /> Prev
          </button>
          <button
            className="btn btn-outline"
            disabled={meta.page >= meta.pages || loading}
            onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}
          >
            Next <FiChevronRight />
          </button>
        </div>
      </div>
    </div>
  );
};

export default AuthEvents;
