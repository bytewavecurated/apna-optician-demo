import React, { useCallback, useEffect, useState } from 'react';
import api from '../../services/api';

const VIEWS = {
  shipments: 'Shiprocket and courier cash',
  commission: 'Commission by order',
  sellers: 'Seller balances',
  partners: 'Partner balances',
  'seller-payouts': 'Seller payout requests',
  'partner-payouts': 'Partner payouts',
};
const HIDDEN = ['id', 'partnerId'];
const input = { padding: 8, minWidth: 140 };

export default function Money() {
  const [view, setView] = useState('shipments');
  const [filters, setFilters] = useState({ q: '', status: '', from: '', to: '', page: 1 });
  const [data, setData] = useState({ rows: [], total: 0, statuses: [] });
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.get(`/money/${view}`, { params: filters });
      setData(res.data);
    } catch (err) {
      setNote(err.response?.data?.message || 'Could not load.');
    }
  }, [view, filters]);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (request) => {
    try {
      const res = await request();
      setNote(res.data.message || 'Done.');
      load();
    } catch (err) {
      setNote(err.response?.data?.message || 'That did not work.');
    }
  };
  const withText = (label, send) => {
    const value = window.prompt(label);
    if (value) act(() => send(value));
  };
  const set = (patch) => setFilters({ ...filters, page: 1, ...patch });

  const actions = (row) => {
    if (view === 'shipments' && row.status === 'awaiting')
      return (
        <button
          className="btn"
          onClick={() =>
            withText('Bank reference (UTR)', (reference) =>
              api.post(`/money/shipments/${row.id}/received`, { reference })
            )
          }
        >
          Mark received
        </button>
      );
    if (view === 'seller-payouts' && row.status === 'requested')
      return (
        <>
          <button className="btn" onClick={() => act(() => api.patch(`/payouts/${row.id}/approve`))}>
            Approve
          </button>{' '}
          <button
            className="btn"
            onClick={() =>
              withText('Reason for cancelling', (reason) => api.patch(`/payouts/${row.id}/reject`, { reason }))
            }
          >
            Cancel
          </button>
        </>
      );
    if (view === 'seller-payouts' && ['approved', 'processing'].includes(row.status))
      return (
        <>
          {row.status === 'approved' && (
            <button
              className="btn"
              onClick={() =>
                window.confirm(`Send ₹${row.amount} through RazorpayX?`) &&
                act(() => api.post(`/payouts/${row.id}/transfer`))
              }
            >
              Send money
            </button>
          )}{' '}
          <button
            className="btn"
            onClick={() =>
              withText('Bank transfer reference', (reference) =>
                api.post(`/money/seller-payouts/${row.id}/paid`, { reference })
              )
            }
          >
            Mark paid
          </button>
        </>
      );
    const partnerUrl = `/money/partner-payouts/${row.partnerId}/${row.id}`;
    if (view === 'partner-payouts' && row.status === 'awaiting_settlement')
      return (
        <>
          <button className="btn" onClick={() => act(() => api.post(`${partnerUrl}/approve`))}>
            Approve
          </button>{' '}
          <button
            className="btn"
            onClick={() => withText('Reason for cancelling', (reason) => api.post(`${partnerUrl}/cancel`, { reason }))}
          >
            Cancel
          </button>
        </>
      );
    if (view === 'partner-payouts' && row.status === 'approved')
      return (
        <button
          className="btn"
          onClick={() =>
            withText('Bank transfer reference', (reference) =>
              api.post(`/delivery-partner/payouts/${row.id}/settle`, { partnerId: row.partnerId, reference })
            )
          }
        >
          Mark paid
        </button>
      );
    return null;
  };

  const columns = Object.keys(data.rows[0] || {}).filter((k) => !HIDDEN.includes(k));

  return (
    <div style={{ padding: 16 }}>
      <h1>Money and shipments</h1>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        <select
          aria-label="View"
          style={input}
          value={view}
          onChange={(e) => (setView(e.target.value), set({ q: '', status: '' }))}
        >
          {Object.entries(VIEWS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <input
          aria-label="Search"
          placeholder="Search"
          style={input}
          value={filters.q}
          onChange={(e) => set({ q: e.target.value })}
        />
        <select
          aria-label="Status"
          style={input}
          value={filters.status}
          onChange={(e) => set({ status: e.target.value })}
        >
          <option value="">All statuses</option>
          {data.statuses.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <input
          aria-label="From date"
          type="date"
          style={input}
          value={filters.from}
          onChange={(e) => set({ from: e.target.value })}
        />
        <input
          aria-label="To date"
          type="date"
          style={input}
          value={filters.to}
          onChange={(e) => set({ to: e.target.value })}
        />
        {view === 'shipments' && (
          <button className="btn btn-primary" onClick={() => act(() => api.post('/money/shipments/sync'))}>
            Check Shiprocket now
          </button>
        )}
      </div>
      <p role="status">{note}</p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c} style={{ textAlign: 'left', padding: 8, textTransform: 'capitalize' }}>
                  {c}
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => (
              <tr key={row.id} style={{ borderTop: '1px solid #e3e8ec' }}>
                {columns.map((c) => (
                  <td key={c} style={{ padding: 8 }}>
                    {c === 'date' && row[c] ? new Date(row[c]).toLocaleDateString('en-IN') : row[c]}
                  </td>
                ))}
                <td>{actions(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!data.rows.length && <p>Nothing to show.</p>}
      <p>
        {data.total} rows{' '}
        <button
          className="btn"
          disabled={filters.page <= 1}
          onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
        >
          Previous
        </button>{' '}
        <button
          className="btn"
          disabled={filters.page * 50 >= data.total}
          onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
        >
          Next
        </button>
      </p>
    </div>
  );
}
