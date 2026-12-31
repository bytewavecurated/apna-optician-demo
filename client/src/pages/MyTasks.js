import React, { useCallback, useEffect, useState } from 'react';
import api from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import PortalFrame from '../components/PortalFrame';
import { EXECUTIVE_NAV, staffNavFor } from '../utils/portalNav';

const STATUSES = ['open', 'in-progress', 'done'];
const label = (s) => ({ open: 'To do', 'in-progress': 'In progress', done: 'Done' })[s] || s;
const card = { background: '#fff', border: '1px solid var(--border)', borderRadius: 12, padding: 16 };

export default function MyTasks() {
  const { staff, activeRole } = useAuth();
  const [tasks, setTasks] = useState(null);
  const [note, setNote] = useState('');
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');

  const load = useCallback(
    () =>
      api
        .get('/engagement/my-tasks')
        .then((r) => setTasks(r.data.tasks))
        .catch(() => {
          setTasks([]);
          setNote('Sign in as staff or executive to see your tasks.');
        }),
    []
  );
  useEffect(() => {
    load();
  }, [load]);

  const executive = activeRole === 'executive';
  const all = tasks || [];
  const overdue = (t) => t.due && t.status !== 'done' && new Date(t.due) < new Date(new Date().toDateString());
  const shown = all.filter(
    (t) => (!status || t.status === status) && `${t.title} ${t.details}`.toLowerCase().includes(query.toLowerCase())
  );
  const change = (id, next) =>
    api
      .patch(`/engagement/my-tasks/${id}`, { status: next })
      .then(load)
      .catch(() => setNote('Could not update that task.'));

  return (
    <PortalFrame
      role={executive ? 'executive' : 'staff'}
      items={executive ? EXECUTIVE_NAV : staffNavFor(staff?.permissions)}
    >
      <div style={{ padding: '20px 16px', maxWidth: 900, margin: '0 auto' }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 14 }}>My tasks</h1>
        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))' }}>
          {[
            ...STATUSES.map((s) => [label(s), all.filter((t) => t.status === s).length]),
            ['Overdue', all.filter(overdue).length],
          ].map(([name, count]) => (
            <div key={name} style={card}>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{name}</div>
              <div style={{ fontSize: 22, fontWeight: 700 }}>{count}</div>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, margin: '16px 0' }}>
          <input
            aria-label="Search tasks"
            placeholder="Search tasks"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ flex: '1 1 200px', padding: 10 }}
          />
          <select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            style={{ padding: 10 }}
          >
            <option value="">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </select>
        </div>
        <p role="status">{note || (tasks === null ? 'Loading…' : !shown.length && 'No tasks to show.')}</p>
        {shown.map((t) => (
          <div key={t._id} style={{ ...card, marginBottom: 10 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' }}>
              <strong>{t.title}</strong>
              <select
                aria-label={`Status of ${t.title}`}
                value={t.status}
                onChange={(e) => change(t._id, e.target.value)}
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {label(s)}
                  </option>
                ))}
              </select>
            </div>
            {t.details && <p style={{ margin: '8px 0 0' }}>{t.details}</p>}
            {t.due && (
              <p
                style={{
                  margin: '8px 0 0',
                  fontSize: 13,
                  color: overdue(t) ? 'var(--danger)' : 'var(--text-secondary)',
                }}
              >
                Due {new Date(t.due).toLocaleDateString('en-IN')}
                {overdue(t) && ' (overdue)'}
              </p>
            )}
          </div>
        ))}
      </div>
    </PortalFrame>
  );
}
