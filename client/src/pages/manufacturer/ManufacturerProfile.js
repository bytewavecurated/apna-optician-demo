import React, { useCallback, useEffect, useState } from 'react';
import PortalFrame from '../../components/PortalFrame.jsx';
import { MANUFACTURER_NAV as NAV } from '../../utils/portalNav';
import { FiSend, FiClock, FiCheckCircle, FiAlertCircle } from 'react-icons/fi';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { toastError } from '../../services/errors.js';

/*
 * The company profile.
 *
 * Read-only until you choose to edit, and an edit is a PROPOSAL rather than a
 * save: these details appear on invoices raised against the account, so the live
 * values keep trading until the desk accepts the change.
 */
const FIELDS = [
  ['companyName', 'Company name', 'text', true],
  ['contactPerson', 'Contact person', 'text', true],
  ['phone', 'Contact phone', 'text', false],
  ['gstin', 'GSTIN', 'text', false],
  ['panNumber', 'PAN', 'text', false],
  ['website', 'Website', 'text', false],
  ['street', 'Street', 'text', false],
  ['city', 'City', 'text', false],
  ['state', 'State', 'text', false],
  ['pincode', 'PIN code', 'text', false],
];

const ManufacturerProfile = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/manufacturer/profile');
      const body = res.data || {};
      /* The endpoint returns the record itself; the page needs the editable
         subset and the proposal state alongside it. */
      const live = body.profile || {};
      setData({
        live,
        pending: live.pendingChanges || null,
        profileStatus: live.profileStatus || 'approved',
        reviewNote: live.profileReviewNote || '',
      });
      setForm(live);
    } catch (error) {
      toastError(error, 'Could not load your profile.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async () => {
    setSaving(true);
    try {
      await api.post('/manufacturer/profile/change', form);
      toast.success('Sent for review — 3 to 5 business days.');
      setEditing(false);
      load();
    } catch (error) {
      toastError(error, 'Could not submit the change.');
    } finally {
      setSaving(false);
    }
  };

  const pending = data?.pending;
  const status = data?.profileStatus || 'approved';

  return (
    <PortalFrame role="manufacturer" items={NAV}>
      <div className="container page-wrapper">
        <span className="eyebrow">Account</span>
        <h1 style={{ fontSize: 22, fontWeight: 800, margin: '4px 0 2px' }}>Company &amp; brand profile</h1>
        <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', margin: '0 0 18px' }}>
          These details appear on documents raised against your account. A change is reviewed before it goes live.
        </p>

        {status === 'pending' && pending && (
          <div className="card-flat" style={{ padding: 14, marginBottom: 14, borderLeft: '3px solid var(--warning)' }}>
            <strong>
              <FiClock /> With the desk
            </strong>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
              Your changes are being reviewed — usually 3 to 5 business days. Your current details stay live until then.
            </div>
          </div>
        )}

        {status === 'rejected' && data?.reviewNote && (
          <div className="card-flat" style={{ padding: 14, marginBottom: 14, borderLeft: '3px solid var(--danger)' }}>
            <strong>
              <FiAlertCircle /> Not applied
            </strong>
            <div style={{ fontSize: 13, marginTop: 4 }}>
              <strong>What we found:</strong> {data.reviewNote}
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
              Your existing details are unchanged. An executive will reach out to you shortly.
            </div>
          </div>
        )}

        {status === 'approved' && (
          <div className="card-flat" style={{ padding: 14, marginBottom: 14, borderLeft: '3px solid var(--success)' }}>
            <strong>
              <FiCheckCircle /> Live
            </strong>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
              These are the details on your documents today.
            </div>
          </div>
        )}

        {loading ? (
          <div className="card" style={{ textAlign: 'center', padding: 40 }}>
            <div className="spinner" />
          </div>
        ) : (
          <div className="card">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 12 }}>
              {FIELDS.map(([key, label, , required]) => (
                <label key={key}>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    {label}
                    {required && ' *'}
                  </span>
                  <input
                    className="input"
                    style={{ marginTop: 4 }}
                    value={(editing ? form[key] : data?.live?.[key]) ?? ''}
                    readOnly={!editing}
                    onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                  />
                </label>
              ))}
            </div>

            <label style={{ display: 'block', marginTop: 12 }}>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                Brands manufactured
              </span>
              <input
                className="input"
                style={{ marginTop: 4 }}
                value={
                  (editing ? form.brands : data?.live?.brands || []).join?.()
                    ? (editing ? form.brands : data?.live?.brands || []).join(', ')
                    : ''
                }
                readOnly={!editing}
                onChange={(e) => setForm((f) => ({ ...f, brands: e.target.value }))}
              />
              <span style={{ fontSize: 12, color: 'var(--text-light)' }}>Comma separated.</span>
            </label>

            <label style={{ display: 'block', marginTop: 12 }}>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>About</span>
              <textarea
                className="input"
                rows={3}
                style={{ marginTop: 4 }}
                value={(editing ? form.about : data?.live?.about) ?? ''}
                readOnly={!editing}
                onChange={(e) => setForm((f) => ({ ...f, about: e.target.value }))}
              />
            </label>

            <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
              {!editing ? (
                <button
                  className="btn btn-primary"
                  disabled={status === 'pending'}
                  onClick={() => {
                    setForm(data?.live || {});
                    setEditing(true);
                  }}
                >
                  Update &amp; apply for review
                </button>
              ) : (
                <>
                  <button className="btn btn-primary" onClick={submit} disabled={saving}>
                    <FiSend size={14} style={{ marginRight: 6 }} /> {saving ? 'Sending…' : 'Submit for review'}
                  </button>
                  <button className="btn btn-outline" onClick={() => setEditing(false)} disabled={saving}>
                    Cancel
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </PortalFrame>
  );
};

export default ManufacturerProfile;
