import React, { useCallback, useEffect, useState } from 'react';
import { FiSearch, FiRefreshCw, FiChevronLeft, FiChevronRight, FiCheck, FiX, FiSend } from 'react-icons/fi';
import toast from 'react-hot-toast';
import { admin as adminApi } from '../../services/api';
import { toastError } from '../../services/errors.js';

/*
 * The payout queue.
 *
 * A request is raised by a seller for everything they are owed; this page is
 * where the owner answers it. Approving tells the seller it will be credited;
 * transferring moves the money through RazorpayX; rejecting asks for a reason and
 * sends it.
 *
 * Completed and rejected payouts stay in the list. This is a history as much as a
 * queue - an operator looking for "what did we pay Ray-Ban in November" should
 * find it here rather than in a report.
 */

const STATUS_TONE = {
  requested: { background: 'var(--warning-light)', color: 'var(--warning)' },
  approved: { background: 'var(--brand-light, #e6f2f9)', color: 'var(--brand)' },
  processing: { background: 'var(--brand-light, #e6f2f9)', color: 'var(--brand)' },
  completed: { background: 'var(--success-light)', color: 'var(--success)' },
  rejected: { background: 'var(--danger-light, #fdeaea)', color: 'var(--danger)' },
};

const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const when = (d) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' }) : '—';

const PayoutQueue = () => {
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ total: 0, page: 1, pages: 1, limit: 25 });
  const [razorpayxReady, setRazorpayxReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [filters, setFilters] = useState({ status: 'all', search: '', from: '', to: '', page: 1 });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page: filters.page, limit: 25 };
      if (filters.status && filters.status !== 'all') params.status = filters.status;
      if (filters.search) params.search = filters.search;
      if (filters.from) params.from = filters.from;
      if (filters.to) params.to = filters.to;
      const res = await adminApi.getPayoutQueue(params);
      setRows(res.data?.payouts || []);
      setMeta(res.data?.pagination || { total: 0, page: 1, pages: 1, limit: 25 });
      setRazorpayxReady(Boolean(res.data?.razorpayxReady));
    } catch (error) {
      toastError(error, 'Could not load the payout queue.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  const set = (key, value) => setFilters((f) => ({ ...f, [key]: value, page: 1 }));

  const act = async (id, fn, okMessage) => {
    setBusyId(id);
    try {
      await fn();
      toast.success(okMessage);
      load();
    } catch (error) {
      toastError(error, 'That did not go through.');
    } finally {
      setBusyId(null);
    }
  };

  const reject = (id) => {
    const reason = window.prompt('Why is this payout being rejected? The seller is emailed this.');
    if (!reason || reason.trim().length < 5) {
      if (reason !== null) toast.error('A reason of at least 5 characters is required.');
      return;
    }
    act(id, () => adminApi.rejectPayout(id, reason.trim()), 'Rejected — the seller has been emailed.');
  };

  return (
    <div className="container page-wrapper">
      <div
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}
      >
        <div>
          <span className="eyebrow">Money out</span>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: '4px 0 2px' }}>Payout requests</h1>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', margin: 0 }}>
            Approve, reject, and send through RazorpayX. Completed payouts stay here as history.
          </p>
        </div>
        <button className="btn btn-outline" onClick={load} disabled={loading}>
          <FiRefreshCw size={15} style={{ marginRight: 6 }} /> Refresh
        </button>
      </div>

      {!razorpayxReady && (
        <div
          className="card-flat"
          style={{
            marginTop: 14,
            padding: 12,
            borderLeft: '3px solid var(--warning)',
            fontSize: 13,
            color: 'var(--warning)',
          }}
        >
          RazorpayX is not configured on this server. Approving still works and the seller is notified, but the transfer
          cannot be sent until <code>RAZORPAYX_KEY_ID</code>, <code>RAZORPAYX_KEY_SECRET</code> and{' '}
          <code>RAZORPAYX_ACCOUNT_NUMBER</code> are set.
        </div>
      )}

      <div
        className="card"
        style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', margin: '16px 0' }}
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
            placeholder="Payout number, shop or email…"
            value={filters.search}
            onChange={(e) => set('search', e.target.value)}
          />
        </div>
        <select
          className="input"
          style={{ flex: '0 1 170px' }}
          value={filters.status}
          onChange={(e) => set('status', e.target.value)}
        >
          <option value="all">Any status</option>
          <option value="requested">Requested</option>
          <option value="approved">Approved</option>
          <option value="processing">Processing</option>
          <option value="completed">Completed</option>
          <option value="rejected">Rejected</option>
        </select>
        <input
          className="input"
          type="date"
          style={{ flex: '0 1 150px' }}
          value={filters.from}
          onChange={(e) => set('from', e.target.value)}
        />
        <input
          className="input"
          type="date"
          style={{ flex: '0 1 150px' }}
          value={filters.to}
          onChange={(e) => set('to', e.target.value)}
        />
      </div>

      <div className="card card-flush" style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--text-light)', fontSize: 11.5, letterSpacing: '.05em' }}>
              {['Payout', 'Shop', 'Amount', 'Requested', 'Due', 'Status', ''].map((h) => (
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
                  Reading the queue…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ padding: 26, textAlign: 'center', color: 'var(--text-secondary)' }}>
                  No payout requests match this filter.
                </td>
              </tr>
            ) : (
              rows.map((p) => (
                <tr key={p._id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '11px 14px', fontFamily: 'var(--font-mono)', fontSize: 12.5 }}>
                    {p.payoutNumber}
                  </td>
                  <td style={{ padding: '11px 14px' }}>
                    {p.seller?.shopName || p.seller?.name || '—'}
                    {p.seller?.sellerType === 'manufacturerSeller' && (
                      <span
                        title="Manufacturer's retailer"
                        style={{
                          marginLeft: 6,
                          fontSize: 10.5,
                          fontWeight: 800,
                          padding: '1px 6px',
                          borderRadius: 999,
                          background: 'var(--brand)',
                          color: '#fff',
                        }}
                      >
                        M
                      </span>
                    )}
                  </td>
                  <td style={{ padding: '11px 14px', fontWeight: 700 }}>{money(p.netAmount)}</td>
                  <td style={{ padding: '11px 14px', whiteSpace: 'nowrap' }}>{when(p.requestedAt || p.createdAt)}</td>
                  <td style={{ padding: '11px 14px', whiteSpace: 'nowrap' }}>{when(p.dueDate)}</td>
                  <td style={{ padding: '11px 14px' }}>
                    <span
                      style={{
                        ...(STATUS_TONE[p.status] || {}),
                        padding: '3px 9px',
                        borderRadius: 999,
                        fontSize: 11.5,
                        fontWeight: 700,
                        textTransform: 'capitalize',
                      }}
                    >
                      {p.status}
                    </span>
                  </td>
                  <td style={{ padding: '11px 14px' }}>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {p.status === 'requested' && (
                        <>
                          <button
                            className="btn btn-primary btn-sm"
                            disabled={busyId === p._id}
                            onClick={() =>
                              act(p._id, () => adminApi.approvePayout(p._id), 'Approved — the seller has been emailed.')
                            }
                          >
                            <FiCheck size={13} /> Approve
                          </button>
                          <button
                            className="btn btn-outline btn-sm"
                            disabled={busyId === p._id}
                            onClick={() => reject(p._id)}
                          >
                            <FiX size={13} /> Reject
                          </button>
                        </>
                      )}
                      {p.status === 'approved' && (
                        <button
                          className="btn btn-primary btn-sm"
                          disabled={busyId === p._id || !razorpayxReady}
                          onClick={() => act(p._id, () => adminApi.transferPayout(p._id), 'Sent to RazorpayX.')}
                        >
                          <FiSend size={13} /> Transfer
                        </button>
                      )}
                      {(p.status === 'completed' || p.status === 'rejected') && (
                        <span style={{ fontSize: 12, color: 'var(--text-light)' }}>closed</span>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 }}>
        <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
          {meta.total === 0 ? 'No rows' : `Page ${meta.page} of ${meta.pages} · ${meta.total} payouts`}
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

export default PayoutQueue;
