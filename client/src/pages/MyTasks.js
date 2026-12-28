import React, { useCallback, useEffect, useState } from 'react';
import api from '../services/api';

export default function MyTasks() {
  const [tasks, setTasks] = useState([]);
  const [note, setNote] = useState('');
  const load = useCallback(
    () =>
      api
        .get('/engagement/my-tasks')
        .then((r) => setTasks(r.data.tasks))
        .catch(() => setNote('Sign in as staff or executive to see your tasks.')),
    []
  );
  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="container" style={{ maxWidth: 640, padding: '32px 16px' }}>
      <h1>My tasks</h1>
      <p role="status">{note || (!tasks.length && 'No tasks assigned.')}</p>
      {tasks.map((t) => (
        <div key={t._id} style={{ borderBottom: '1px solid #e3e8ec', padding: '10px 0' }}>
          <strong>{t.title}</strong>
          <p>{t.details}</p>
          <select
            aria-label={`Status of ${t.title}`}
            value={t.status}
            onChange={(e) => api.patch(`/engagement/my-tasks/${t._id}`, { status: e.target.value }).then(load)}
          >
            {['open', 'in-progress', 'done'].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
      ))}
    </div>
  );
}
