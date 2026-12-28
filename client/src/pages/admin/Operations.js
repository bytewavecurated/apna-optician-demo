import React, { useCallback, useEffect, useState } from 'react';
import api from '../../services/api';

const box = { background: '#fff', border: '1px solid #e3e8ec', borderRadius: 10, padding: 16, marginBottom: 20 };
const field = { display: 'block', width: '100%', padding: 8, margin: '4px 0 10px' };
const STATUSES = ['confirmed', 'processing', 'shipped', 'out_for_delivery', 'delivered', 'cancelled'];

export default function Operations() {
  const [bookings, setBookings] = useState([]);
  const [work, setWork] = useState({ tasks: [], people: [] });
  const [wa, setWa] = useState(null);
  const [task, setTask] = useState({ title: '', details: '', assignee: '', due: '' });
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    try {
      const [a, t, w] = await Promise.all([
        api.get('/engagement/admin/appointments'),
        api.get('/engagement/admin/tasks'),
        api.get('/engagement/admin/whatsapp'),
      ]);
      setBookings(a.data.appointments);
      setWork(t.data);
      setWa({ ...w.data, settings: { templates: {}, ...w.data.settings } });
    } catch {
      setNote('Could not load. Please sign in again.');
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (request, done) => {
    try {
      const { data } = await request;
      setNote(data.message || done);
      load();
    } catch (err) {
      setNote(err.response?.data?.message || 'That did not work.');
    }
  };
  const set = (patch) => setWa({ ...wa, settings: { ...wa.settings, ...patch } });

  return (
    <div style={{ padding: 16 }}>
      <h1>Operations</h1>
      <p role="status">{note}</p>

      <section style={box}>
        <h2>Bookings</h2>
        {!bookings.length && <p>No bookings yet.</p>}
        {bookings.map((b) => (
          <p key={b._id}>
            {new Date(b.date).toLocaleDateString('en-IN')} · {b.type} · {b.name} · {b.phone} · {b.pincode}{' '}
            <select
              aria-label="Booking status"
              value={b.status}
              onChange={(e) =>
                act(
                  api.patch(`/engagement/admin/appointments/${b._id}`, { status: e.target.value }),
                  'Booking updated.'
                )
              }
            >
              {['requested', 'confirmed', 'cancelled', 'done'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </p>
        ))}
      </section>

      <section style={box}>
        <h2>Staff and executive tasks</h2>
        <input
          aria-label="Task title"
          placeholder="Task title"
          maxLength={120}
          style={field}
          value={task.title}
          onChange={(e) => setTask({ ...task, title: e.target.value })}
        />
        <textarea
          aria-label="Details"
          placeholder="Details"
          maxLength={1000}
          style={field}
          value={task.details}
          onChange={(e) => setTask({ ...task, details: e.target.value })}
        />
        <select
          aria-label="Assign to"
          style={field}
          value={task.assignee}
          onChange={(e) => setTask({ ...task, assignee: e.target.value })}
        >
          <option value="">Assign to…</option>
          {work.people.map((p) => (
            <option key={p.email} value={p.email}>
              {p.name} ({p.email})
            </option>
          ))}
        </select>
        <input
          aria-label="Due date"
          type="date"
          style={field}
          value={task.due}
          onChange={(e) => setTask({ ...task, due: e.target.value })}
        />
        <button
          className="btn btn-primary"
          disabled={!task.title || !task.assignee}
          onClick={() => act(api.post('/engagement/admin/tasks', task), 'Task assigned.')}
        >
          Assign task
        </button>
        {work.tasks.map((t) => (
          <p key={t._id}>
            <strong>{t.title}</strong> · {t.assignee} · {t.status}
          </p>
        ))}
      </section>

      {wa && (
        <section style={box}>
          <h2>WhatsApp order updates</h2>
          <p>
            {wa.configured
              ? 'Server credentials are set.'
              : 'Not connected yet: add the Twilio settings on the server.'}
          </p>
          <label>
            <input type="checkbox" checked={wa.settings.enabled} onChange={(e) => set({ enabled: e.target.checked })} />{' '}
            Send updates to customers who opted in
          </label>
          {STATUSES.map((s) => (
            <div key={s}>
              <label>
                <input
                  type="checkbox"
                  checked={wa.settings.statuses.includes(s)}
                  onChange={(e) =>
                    set({
                      statuses: e.target.checked
                        ? [...wa.settings.statuses, s]
                        : wa.settings.statuses.filter((x) => x !== s),
                    })
                  }
                />{' '}
                {s.replace(/_/g, ' ')}
              </label>
              <input
                aria-label={`Template ID for ${s}`}
                placeholder="Approved template ID (HX…)"
                style={field}
                value={wa.settings.templates[s] || ''}
                onChange={(e) => set({ templates: { ...wa.settings.templates, [s]: e.target.value } })}
              />
            </div>
          ))}
          <button
            className="btn btn-primary"
            onClick={() => act(api.put('/engagement/admin/whatsapp', wa.settings), 'Saved.')}
          >
            Save
          </button>
          <input
            aria-label="Test number"
            placeholder="Test mobile number"
            style={field}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <button className="btn" onClick={() => act(api.post('/engagement/admin/whatsapp/test', { phone }), 'Sent.')}>
            Send test
          </button>
          {wa.log.map((l) => (
            <p key={l._id}>
              {l.order} · {l.status} · {l.to} · {l.ok ? 'sent' : l.error}
            </p>
          ))}
        </section>
      )}
    </div>
  );
}
