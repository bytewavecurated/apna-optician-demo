import React, { useCallback, useEffect, useState } from 'react';
import PortalFrame from '../../components/PortalFrame.jsx';
import { SELLER_NAV as NAV } from '../../utils/portalNav';
import { FiCheckCircle, FiClock, FiAlertCircle, FiUpload } from 'react-icons/fi';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { toastError } from '../../services/errors.js';

/*
 * A seller's own verification state.
 *
 * Two separate gates, in order: the account, then the bank account. The second
 * form does not appear until the first is verified, because the server refuses it
 * anyway and showing a form that will be rejected is worse than not showing it.
 */

const TONE = {
  verified: { icon: <FiCheckCircle />, color: 'var(--success)', label: 'Verified' },
  pending: { icon: <FiClock />, color: 'var(--warning)', label: 'With the desk' },
  rejected: { icon: <FiAlertCircle />, color: 'var(--danger)', label: 'Needs attention' },
  draft: { icon: <FiUpload />, color: 'var(--text-secondary)', label: 'Not submitted' },
};

const Pill = ({ status }) => {
  const tone = TONE[status] || TONE.draft;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 10px',
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 700,
        color: tone.color,
        background: 'var(--bg-page)',
        border: `1px solid ${tone.color}`,
      }}
    >
      {tone.icon} {tone.label}
    </span>
  );
};

const SellerVerification = () => {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ accountHolder: '', bankName: '', ifsc: '', accountNumber: '', branch: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/seller-verification/me');
      setState(res.data);
    } catch (error) {
      toastError(error, 'Could not read your verification state.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const submitAccount = async () => {
    setSaving(true);
    try {
      await api.post('/seller-verification/account/submit');
      toast.success('Sent to the desk — 3 to 5 business days.');
      load();
    } catch (error) {
      toastError(error, 'Could not submit your account.');
    } finally {
      setSaving(false);
    }
  };

  const submitBank = async () => {
    setSaving(true);
    try {
      await api.post('/seller-verification/bank', form);
      toast.success('Bank details received — we will verify within 3 to 5 business days.');
      setForm({ accountHolder: '', bankName: '', ifsc: '', accountNumber: '', branch: '' });
      load();
    } catch (error) {
      toastError(error, 'Could not save your bank details.');
    } finally {
      setSaving(false);
    }
  };

  const account = state?.account || { status: 'draft' };
  const bank = state?.bank;
  const accountVerified = account.status === 'verified';

  return (
    <PortalFrame role="seller" items={NAV}>
      <div className="container page-wrapper">
        <span className="eyebrow">Account</span>
        <h1 style={{ fontSize: 22, fontWeight: 800, margin: '4px 0 2px' }}>Verification</h1>
        <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', margin: '0 0 18px' }}>
          Two steps, in order: your account, then the bank account we pay you into.
        </p>

        {loading ? (
          <div className="card" style={{ textAlign: 'center', padding: 40 }}>
            <div className="spinner" />
          </div>
        ) : (
          <>
            <div className="card" style={{ marginBottom: 14 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <h2 style={{ fontSize: 15.5, fontWeight: 700, margin: '0 0 4px' }}>1. Your account</h2>
                  <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0 }}>
                    Required before you can list products or take orders.
                  </p>
                </div>
                <Pill status={account.status} />
              </div>

              {account.status === 'rejected' && account.note && (
                <div
                  className="card-flat"
                  style={{ marginTop: 12, padding: 12, borderLeft: '3px solid var(--danger)', fontSize: 13 }}
                >
                  <strong>What we found:</strong> {account.note}
                  <div style={{ marginTop: 6, color: 'var(--text-secondary)' }}>
                    Your existing details are unchanged. An executive will reach out to you shortly.
                  </div>
                </div>
              )}

              {(account.status === 'draft' || account.status === 'rejected') && (
                <button className="btn btn-primary" style={{ marginTop: 12 }} onClick={submitAccount} disabled={saving}>
                  {saving ? 'Sending…' : 'Submit for verification'}
                </button>
              )}
              {account.status === 'pending' && (
                <p style={{ margin: '12px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
                  With the Apna Optician desk — usually 3 to 5 business days.
                </p>
              )}
            </div>

            <div className="card" style={{ opacity: accountVerified ? 1 : 0.6 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <h2 style={{ fontSize: 15.5, fontWeight: 700, margin: '0 0 4px' }}>2. Bank account</h2>
                  <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0 }}>
                    Where your payouts are sent. Opens once step 1 is verified.
                  </p>
                </div>
                <Pill status={bank?.status || 'draft'} />
              </div>

              {!accountVerified ? (
                <p style={{ margin: '12px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
                  Available after your account is verified.
                </p>
              ) : bank?.status === 'verified' ? (
                <div style={{ marginTop: 12, fontSize: 13.5 }}>
                  <strong>
                    {bank.bankName} · •••• {bank.accountLast4}
                  </strong>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    {bank.accountHolder} · {bank.ifsc}
                  </div>
                </div>
              ) : bank?.status === 'pending' ? (
                <p style={{ margin: '12px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
                  Received, ending •••• {bank.accountLast4}. We will verify within 3 to 5 business days.
                </p>
              ) : (
                <div
                  style={{
                    marginTop: 12,
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))',
                    gap: 10,
                  }}
                >
                  {[
                    ['accountHolder', 'Account holder name'],
                    ['bankName', 'Bank name'],
                    ['ifsc', 'IFSC (e.g. HDFC0001234)'],
                    ['accountNumber', 'Account number'],
                    ['branch', 'Branch (optional)'],
                  ].map(([key, label]) => (
                    <label key={key}>
                      <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>{label}</span>
                      <input
                        className="input"
                        style={{ marginTop: 4 }}
                        value={form[key]}
                        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                      />
                    </label>
                  ))}
                  <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                    <button className="btn btn-primary btn-block" onClick={submitBank} disabled={saving}>
                      {saving ? 'Saving…' : 'Submit bank details'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </PortalFrame>
  );
};

export default SellerVerification;
