import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FiLock, FiArrowLeft } from 'react-icons/fi';
import toast from 'react-hot-toast';
import { useAuth } from '../contexts/AuthContext';
import DevCodeNotice from '../components/DevCodeNotice';
import api from '../services/api';

/*
 * The second half of a console sign-in.
 *
 * Three consoles (manufacturer, retailer, executive) sent the browser to
 * /<console>/verify-otp after a correct password and there was no such route:
 * the catch-all turned it into a redirect to the storefront home, which read as
 * "my login did nothing". The verify calls already existed in the auth context -
 * only the screen between the password and the dashboard was missing.
 *
 * One component for all three: the shape is identical, only the id, the call and
 * the destination differ.
 */
const CONSOLES = {
  manufacturer: {
    title: 'Manufacturer console',
    idKey: 'manufacturerId',
    verify: 'verifyManufacturerLoginOTP',
    resend: '/manufacturer/resend-login-otp',
    destination: '/manufacturer/dashboard',
    loginPath: '/manufacturer/login',
  },
  'manufacturer-seller': {
    title: 'Retailer console',
    idKey: 'sellerId',
    verify: 'verifyManufacturerSellerLoginOTP',
    resend: '/manufacturer-seller/resend-login-otp',
    destination: '/manufacturer-seller/dashboard',
    loginPath: '/manufacturer-seller/login',
  },
  executive: {
    title: 'Executive console',
    idKey: 'executiveId',
    verify: 'verifyExecutiveLoginOTP',
    resend: '/executive/resend-login-otp',
    destination: '/executive/dashboard',
    loginPath: '/executive/login',
  },
};

const ConsoleOtpVerify = ({ console: consoleKey }) => {
  const config = CONSOLES[consoleKey];
  const navigate = useNavigate();
  const location = useLocation();
  const auth = useAuth();
  const [otp, setOtp] = useState('');
  /* Seconds until a new code may be asked for. The server enforces the same
     window; this only stops the button being pressed into a refusal. */
  const [resendIn, setResendIn] = useState(60);
  const [resending, setResending] = useState(false);
  const [freshCode, setFreshCode] = useState(null);
  const [busy, setBusy] = useState(false);

  const state = location.state || {};
  const id = state[config.idKey];
  const email = state.email;
  const devCode = state.devCode;

  /* Arriving here without a pending sign-in means a reload or a pasted URL: the
     id lived in router state, which does not survive either. */
  useEffect(() => {
    if (!id) navigate(config.loginPath, { replace: true });
  }, [id, navigate, config.loginPath]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const resend = async () => {
    setResending(true);
    try {
      const res = await api.post(config.resend, { [config.idKey]: id });
      toast.success(res.data?.message || 'A new code is on its way.');
      /* In demo the server hands the new code back, so the screen shows the one
         that actually works - the old code is dead the moment this runs. */
      if (res.data?.devCode) setFreshCode(res.data.devCode);
      setOtp('');
      setResendIn(res.data?.retryAfterSeconds || 60);
    } catch (error) {
      const wait = error.response?.data?.retryAfterSeconds;
      if (wait) setResendIn(wait);
      toast.error(error.response?.data?.message || 'Could not send a new code.');
    } finally {
      setResending(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(otp)) {
      toast.error('Enter the 6-digit code', { id: 'otp-shape' });
      return;
    }
    setBusy(true);
    try {
      const result = await auth[config.verify](id, otp);
      if (result.success) navigate(config.destination, { replace: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--bg-page)',
        padding: '24px 16px',
      }}
    >
      <div className="card" style={{ maxWidth: 420, width: '100%', padding: 'var(--card-pad)' }}>
        <span className="eyebrow">Verification</span>
        <h1 style={{ fontSize: 20, fontWeight: 800, margin: '8px 0 4px' }}>{config.title}</h1>
        <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', margin: '0 0 18px' }}>
          Enter the 6-digit code sent to {email || 'your registered address'}.
        </p>

        <DevCodeNotice code={freshCode || devCode} />

        <form onSubmit={submit}>
          <label htmlFor="otp" style={{ fontSize: 13, fontWeight: 600, display: 'block', marginBottom: 6 }}>
            Verification code
          </label>
          <div style={{ position: 'relative', marginBottom: 16 }}>
            <FiLock
              style={{
                position: 'absolute',
                left: 12,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-light)',
              }}
            />
            <input
              id="otp"
              className="input"
              style={{ paddingLeft: 36, letterSpacing: 4, fontFamily: 'var(--font-mono)' }}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
              placeholder="••••••"
            />
          </div>
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Verifying…' : 'Verify and continue'}
          </button>
        </form>

        <button
          type="button"
          className="btn btn-outline btn-block"
          style={{ marginTop: 10 }}
          onClick={resend}
          disabled={resending || resendIn > 0}
        >
          {resendIn > 0 ? `Resend code in ${resendIn}s` : resending ? 'Sending…' : 'Resend code'}
        </button>

        <button
          type="button"
          className="btn btn-outline btn-block"
          style={{ marginTop: 10 }}
          onClick={() => navigate(config.loginPath, { replace: true })}
        >
          <FiArrowLeft size={15} /> Back to sign-in
        </button>
      </div>
    </div>
  );
};

export default ConsoleOtpVerify;
