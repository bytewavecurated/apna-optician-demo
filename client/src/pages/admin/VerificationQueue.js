import React, { useCallback, useEffect, useState } from 'react';
import { FiCheck, FiX, FiRefreshCw } from 'react-icons/fi';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { toastError } from '../../services/errors.js';

/*
 * The verification desk.
 *
 * Two queues on one page - accounts waiting to be opened, and bank accounts
 * waiting to be confirmed - because they are the same job done at the same desk.
 * New arrivals sit at the top and decided ones slide down.
 */
const VerificationQueue = () => {
  const [data, setData] = useState({ accounts: [], banks: [] });
  const [status, setStatus] = useState('pending');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/seller-verification/queue', { params: { status, limit: 50 } });
      setData({ accounts: res.data?.accounts || [], banks: res.data?.banks || [] });
    } catch (error) {
      toastError(error, 'Could not read the verification queue.');
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    load();
  }, [load]);

  const decide = async (kind, id, decision) => {
    let note = '';
    if (decision === 'rejected') {
      note = window.prompt('What did you find? The seller is emailed this.') || '';
      if (note.trim().length < 5) {
        if (note !== '') toast.error('A reason of at least 5 characters is required.');
        return;
      }
    }
    setBusy(id);
    try {
      const url = kind === 'account' ? `/seller-verification/account/${id}` : `/seller-verification/bank/${id}`;
      await api.patch(url, { decision, note: note.trim() });
      toast.success(
        decision === 'verified' ? 'Verified — the seller has been emailed.' : 'Rejected — the seller has been emailed.'
      );
      load();
    } catch (error) {
      toastError(error, 'That did not go through.');
    } finally {
      setBusy(null);
    }
  };

  const when = (d) =>
    d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' }) : '—';

  const Section = ({ title, rows, kind, render }) => (
    <div style={{ marginBottom: 26 }}>
      <h2 style={{ fontSize: 15, fontWeight: 800, margin: '0 0 10px' }}>{title}</h2>
      <div className="card card-flush" style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)' }}>
                  Nothing waiting here.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row._id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '12px 14px' }}>{render(row)}</td>
                  <td
                    style={{
                      padding: '12px 14px',
                      whiteSpace: 'nowrap',
                      color: 'var(--text-secondary)',
                      fontSize: 12.5,
                    }}
                  >
                    {when(row.verificationSubmittedAt || row.submittedAt)}
                  </td>
                  <td style={{ padding: '12px 14px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'inline-flex', gap: 6 }}>
                      <button
                        className="btn btn-primary btn-sm"
                        disabled={busy === row._id}
                        onClick={() => decide(kind, row._id, 'verified')}
                      >
                        <FiCheck size={13} /> Verify
                      </button>
                      <button
                        className="btn btn-outline btn-sm"
                        disabled={busy === row._id}
                        onClick={() => decide(kind, row._id, 'rejected')}
                      >
                        <FiX size={13} /> Reject
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div className="container page-wrapper">
      <div
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}
      >
        <div>
          <span className="eyebrow">Onboarding</span>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: '4px 0 2px' }}>Verification</h1>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', margin: 0 }}>
            New applications sit at the top. Both decisions email the seller.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="pending">Waiting</option>
            <option value="verified">Verified</option>
            <option value="rejected">Rejected</option>
            <option value="all">All</option>
          </select>
          <button className="btn btn-outline" onClick={load} disabled={loading}>
            <FiRefreshCw size={15} />
          </button>
        </div>
      </div>

      <div style={{ marginTop: 18 }}>
        <Section
          title={`Seller accounts (${data.accounts.length})`}
          rows={data.accounts}
          kind="account"
          render={(s) => (
            <div>
              <strong>{s.shopName || s.name || 'Unnamed shop'}</strong>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                {s.email} · {s.phone || 'no phone'}
              </div>
            </div>
          )}
        />
        <Section
          title={`Bank accounts (${data.banks.length})`}
          rows={data.banks}
          kind="bank"
          render={(b) => (
            <div>
              <strong>
                {b.seller?.shopName || b.seller?.name || 'Seller'} — {b.bankName} •••• {b.accountLast4}
              </strong>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                {b.accountHolder} · {b.ifsc}
              </div>
            </div>
          )}
        />
      </div>
    </div>
  );
};

export default VerificationQueue;
