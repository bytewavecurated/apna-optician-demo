import React, { useEffect, useMemo, useState } from 'react';
import { admin as adminApi } from '../../services/api';
import toast from 'react-hot-toast';
import BackButton from '../../components/BackButton';

/*
 * Security Desk — credential recovery, step-up enforcement and the audit
 * trail, in one page the owner can actually operate.
 *
 * Design rules baked in from the doctrine it enforces:
 *  - every write here RE-PROVES the acting admin's password (a stale tab is
 *    not an identity);
 *  - a temporary password appears ONCE, then only the audit knows it happened;
 *  - contact changes verify the NEW contact by OTP before committing;
 *  - the event log is part of the same page as the actions it records.
 */
const TYPES = ['all', 'admin', 'staff', 'seller', 'manufacturer', 'manufacturerSeller', 'executive', 'deliveryPartner'];
const maskEmail = (e) => (e ? `${String(e).slice(0, 2)}•••@${String(e).split('@')[1] || ''}` : '—');
const maskPhone = (p) => (p ? `••••${String(p).slice(-3)}` : '未設定');

export default function SecurityRecovery() {
  const [rows, setRows] = useState([]);
  const [events, setEvents] = useState([]);
  const [caps, setCaps] = useState(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [type, setType] = useState('all');
  const [busy, setBusy] = useState('');
  const [modal, setModal] = useState(null); // {row, kind, fields:{}, result}

  const load = async () => {
    setLoading(true);
    try {
      const [a, b, c] = await Promise.all([
        adminApi.securityAccounts({}),
        adminApi.securityAudit({ limit: 120 }),
        adminApi.securityPermissions(),
      ]);
      setRows(a.data.accounts || []);
      setEvents(b.data.events || []);
      setCaps(c.data.capabilities || null);
    } catch (e) {
      toast.error(e.response?.data?.message || 'Could not load the security desk');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (type === 'all' || r.type === type) &&
        (!needle || `${r.name} ${r.email} ${r.id}`.toLowerCase().includes(needle))
    );
  }, [rows, q, type]);

  const callRecovery = async (payload) => {
    setBusy(`${payload.type}:${payload.id}`);
    try {
      const res = await adminApi.securityRecovery(payload);
      return res.data;
    } catch (e) {
      toast.error(e.response?.data?.message || 'Action failed');
      throw e;
    } finally {
      setBusy('');
    }
  };

  const openReset = (row) => setModal({ row, kind: 'reset', fields: { adminPassword: '' } });
  const openContact = (row) =>
    setModal({ row, kind: 'contact', fields: { adminPassword: '', email: row.email || '', phone: row.phone || '' } });

  const doReset = async () => {
    try {
      const data = await callRecovery({
        type: modal.row.type,
        id: modal.row.id,
        action: 'reset-password',
        adminPassword: modal.fields.adminPassword,
      });
      setModal({ ...modal, result: data.temporaryPassword });
      load();
    } catch {
      /* toast raised */
    }
  };

  const doContactSend = async () => {
    try {
      const data = await callRecovery({
        type: modal.row.type,
        id: modal.row.id,
        action: 'set-contact',
        adminPassword: modal.fields.adminPassword,
        email: modal.fields.email || undefined,
        phone: modal.fields.phone || undefined,
      });
      setModal({ ...modal, sent: true, devCode: data.devCode, message: data.message });
    } catch {
      /* toast */
    }
  };

  const doContactVerify = async () => {
    try {
      const data = await callRecovery({
        type: modal.row.type,
        id: modal.row.id,
        action: 'verify-binding',
        code: modal.fields.code,
        adminPassword: modal.fields.adminPassword,
      });
      toast.success(data.message || 'Contact updated.');
      setModal(null);
      load();
    } catch {
      /* toast */
    }
  };

  const toggleEnforce = async (row, enforce) => {
    try {
      const adminPassword = window.prompt(
        `Confirm YOUR admin password to ${enforce ? 'enforce' : 'release'} step-up for ${row.name || row.email}:`
      );
      if (!adminPassword) return;
      await callRecovery({
        type: row.type,
        id: row.id,
        action: enforce ? 'mfa-enforce' : 'mfa-release',
        adminPassword,
      });
      toast.success(enforce ? 'Step-up enforced.' : 'Step-up counter restarted.');
      load();
    } catch {
      /* toast */
    }
  };

  const doUnlock = async (row) => {
    const adminPassword = window.prompt(`Confirm YOUR admin password to unlock ${row.name || row.email}:`);
    if (!adminPassword) return;
    try {
      await callRecovery({ type: row.type, id: row.id, action: 'unlock', adminPassword });
      toast.success('Lock cleared.');
      load();
    } catch {
      /* toast */
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg-primary)' }}>
      <div className="container page-wrapper" style={{ width: '100%' }}>
        <BackButton />
        <span className="eyebrow">Access & recovery</span>
        <h1 style={{ fontSize: '26px', fontWeight: 700, margin: '6px 0 4px' }}>Security desk</h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: 14, maxWidth: '64ch', margin: '0 0 22px' }}>
          Every account that signs into this platform, the second factors they carry, and the record of what was changed
          for them. Anything written here costs you your own password first.
        </p>

        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16, alignItems: 'center' }}>
          <input
            className="input"
            placeholder="Search name, email, id…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{ maxWidth: 320 }}
          />
          <div className="faq2-chips" style={{ margin: 0 }}>
            {TYPES.map((t) => (
              <button key={t} className={`faq2-chip ${type === t ? 'on' : ''}`} onClick={() => setType(t)}>
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="card" style={{ overflowX: 'auto' }}>
          {loading ? (
            <div style={{ padding: 40, textAlign: 'center' }}>
              <div className="spinner" />
            </div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
              <thead>
                <tr>
                  {['Who', 'Type', 'Sign-in contacts', 'Second factor', 'Last login', 'Actions'].map((h) => (
                    <th key={h} style={{ textAlign: 'left', padding: '12px', borderBottom: '1px solid var(--border)' }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={`${r.type}:${r.id}`} style={{ opacity: r.active ? 1 : 0.55 }}>
                    <td style={{ padding: '12px', borderBottom: '1px solid var(--border-light)' }}>
                      <strong>{r.name || '—'}</strong>
                      <div className="mono-sub" style={{ color: 'var(--text-light)', fontSize: 11 }}>
                        {r.id}
                      </div>
                    </td>
                    <td style={{ padding: '12px', borderBottom: '1px solid var(--border-light)' }}>{r.type}</td>
                    <td style={{ padding: '12px', borderBottom: '1px solid var(--border-light)' }}>
                      <div>{maskEmail(r.email)}</div>
                      <div className="mono-sub" style={{ color: 'var(--text-light)', fontSize: 12 }}>
                        {maskPhone(r.phone)}
                      </div>
                    </td>
                    <td style={{ padding: '12px', borderBottom: '1px solid var(--border-light)' }}>
                      {r.mfa?.totp ? (
                        <span className="badge badge-success">authenticator</span>
                      ) : r.mfa?.enforced ? (
                        <span className="badge badge-warning">step-up enforced</span>
                      ) : (
                        <span className="badge" style={{ background: 'var(--bg-subtle)', color: 'var(--text-light)' }}>
                          {r.mfa ? `${r.mfa.since}/3 logins` : 'default'}
                        </span>
                      )}
                    </td>
                    <td
                      style={{
                        padding: '12px',
                        borderBottom: '1px solid var(--border-light)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {r.lastLoginAt ? new Date(r.lastLoginAt).toLocaleString() : 'never'}
                    </td>
                    <td
                      style={{ padding: '12px', borderBottom: '1px solid var(--border-light)', whiteSpace: 'nowrap' }}
                    >
                      <button className="btn btn-outline" style={{ marginRight: 6 }} onClick={() => openReset(r)}>
                        Reset password
                      </button>
                      <button className="btn btn-outline" style={{ marginRight: 6 }} onClick={() => openContact(r)}>
                        Change binding
                      </button>
                      {r.mfa?.enforced ? (
                        <button className="btn btn-outline" onClick={() => toggleEnforce(r, false)}>
                          Release 2FA
                        </button>
                      ) : (
                        <button className="btn btn-outline" onClick={() => toggleEnforce(r, true)}>
                          Enforce 2FA
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {caps && (
          <div className="card" style={{ padding: 24, marginTop: 26 }}>
            <h2 style={{ fontSize: 17, marginBottom: 12 }}>Jobs each desk is built for</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 16 }}>
              {Object.entries(caps).map(([role, list]) => (
                <div key={role}>
                  <strong style={{ textTransform: 'capitalize', fontSize: 13.5 }}>{role}</strong>
                  <ul
                    style={{
                      margin: '6px 0 0',
                      paddingLeft: 18,
                      color: 'var(--text-secondary)',
                      fontSize: 13,
                      lineHeight: 1.7,
                    }}
                  >
                    {list.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="card" style={{ padding: 24, marginTop: 26 }}>
          <h2 style={{ fontSize: 17, marginBottom: 4 }}>Recent privileged actions</h2>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 14px' }}>
            Who touched whose credentials, and when. Values are never recorded — only that something changed.
          </p>
          {events.length === 0 ? <p style={{ color: 'var(--text-light)', fontSize: 13 }}>No entries yet.</p> : null}
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, fontSize: 13 }}>
            {events.map((e) => (
              <li
                key={e._id}
                style={{
                  display: 'flex',
                  gap: 10,
                  padding: '9px 0',
                  borderBottom: '1px solid var(--border-light)',
                  flexWrap: 'wrap',
                }}
              >
                <span className="mono-sub" style={{ color: 'var(--text-light)', minWidth: 150 }}>
                  {new Date(e.at).toLocaleString()}
                </span>
                <span className="badge badge-warning">{e.action}</span>
                <span>
                  {e.actor} → {e.target}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {modal && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(12,20,19,0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 320,
            padding: 16,
          }}
        >
          <div className="rx-slip" style={{ width: '100%', maxWidth: 480, padding: '26px 26px 22px' }}>
            <span className="eyebrow">
              {modal.kind === 'reset' ? 'Re-issue credentials' : 'Move a sign-in contact'}
            </span>
            <h3 style={{ margin: '8px 0 2px', fontSize: 17 }}>{modal.row.name || modal.row.email || modal.row.id}</h3>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0 }}>
              {modal.kind === 'reset'
                ? 'A random one-time password replaces the old one. It appears here once and nowhere after.'
                : 'The new contact must pass an OTP challenge BEFORE it becomes the sign-in route.'}
            </p>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 500, margin: '16px 0 6px' }}>
              Your admin password (re-proof)
            </label>
            <input
              className="input"
              type="password"
              value={modal.fields.adminPassword}
              onChange={(e) => setModal({ ...modal, fields: { ...modal.fields, adminPassword: e.target.value } })}
            />
            {modal.kind === 'contact' && !modal.sent && (
              <>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 500, margin: '12px 0 6px' }}>
                  New email
                </label>
                <input
                  className="input"
                  value={modal.fields.email}
                  onChange={(e) => setModal({ ...modal, fields: { ...modal.fields, email: e.target.value } })}
                />
              </>
            )}
            {modal.sent && !modal.result && (
              <>
                <p style={{ fontSize: 13, marginTop: 12 }}>{modal.message}</p>
                {modal.devCode && (
                  <p className="mono-sub" style={{ fontSize: 12, color: 'var(--brand)' }}>
                    Development code: {modal.devCode}
                  </p>
                )}
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 500, margin: '10px 0 6px' }}>
                  Verification code
                </label>
                <input
                  className="input"
                  placeholder="123456"
                  value={modal.fields.code || ''}
                  onChange={(e) =>
                    setModal({
                      ...modal,
                      fields: { ...modal.fields, code: e.target.value.replace(/\D/g, '').slice(0, 6) },
                    })
                  }
                />
              </>
            )}
            {modal.kind === 'reset' && modal.result && (
              <div style={{ margin: '14px 0', padding: '12px 14px', background: 'var(--bg-subtle)', borderRadius: 10 }}>
                <div style={{ fontSize: 12, color: 'var(--text-light)', marginBottom: 4 }}>
                  Temporary password — shown once
                </div>
                <div className="kpi-num" style={{ fontSize: 15 }}>
                  {modal.result}
                </div>
              </div>
            )}
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18 }}>
              {!modal.result ? (
                <>
                  <button className="btn btn-outline" onClick={() => setModal(null)}>
                    Close
                  </button>
                  {modal.kind === 'reset' ? (
                    <button
                      className="btn btn-primary"
                      disabled={!modal.fields.adminPassword || !!busy}
                      onClick={doReset}
                    >
                      Issue new password
                    </button>
                  ) : modal.sent ? (
                    <button className="btn btn-primary" disabled={!modal.fields.code} onClick={doContactVerify}>
                      Verify & commit
                    </button>
                  ) : (
                    <button className="btn btn-primary" disabled={!modal.fields.adminPassword} onClick={doContactSend}>
                      Send OTP to new contact
                    </button>
                  )}
                </>
              ) : (
                <button className="btn btn-primary" onClick={() => setModal(null)}>
                  Done — it is recorded
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
