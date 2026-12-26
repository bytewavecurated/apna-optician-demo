import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiMail, FiLock, FiShield, FiKey } from 'react-icons/fi';
import { motion } from 'framer-motion';
import { useAuth } from '../../contexts/AuthContext';
import toast from 'react-hot-toast';
import api from '../../services/api';
import Logo from '../../components/Logo';

const AdminLogin = () => {
  const [step, setStep] = useState(1); // 1: email/password, 2: OTP
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const [resending, setResending] = useState(false);
  const [mfaTicket, setMfaTicket] = useState(null);
  const [devCode, setDevCode] = useState(null);
  const [via, setVia] = useState('email');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const { adminLogin, verifyAdminLoginOTP } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email || !password) {
      toast.error('Please fill in all fields');
      return;
    }

    setLoading(true);
    /* finally, not a bare statement after the await: a rejected promise used to
       leave the button spinning with no way back. */
    let result;
    try {
      result = await adminLogin(email, password);
    } finally {
      setLoading(false);
    }

    if (result.success) {
      if (result.requiresOTP) {
        setMfaTicket(result.ticket || result.mfaTicket || null);
        setDevCode(result.devCode || null);
        setVia(result.via || 'email');
        setNotice(result.message || '');
        setStep(2);
        toast.success(result.message || 'Verification code sent');
      } else if (result.token) {
        navigate('/admin');
      }
    } else {
      toast.error(result.message || 'Login failed');
    }
  };

  useEffect(() => {
    if (step !== 2 || resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [step, resendIn]);

  const handleResend = async () => {
    setResending(true);
    try {
      const res = await api.post('/admin/auth/resend-login-otp', { email });
      toast.success(res.data?.message || 'A new code is on its way.');
      if (res.data?.devCode) setDevCode(res.data.devCode);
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

  const handleOTPSubmit = async (e) => {
    e.preventDefault();
    if (!otp || otp.length !== 6) {
      toast.error('Please enter a valid 6-digit OTP');
      return;
    }

    setLoading(true);
    let result;
    try {
      result = await verifyAdminLoginOTP(email, otp, mfaTicket || undefined);
    } finally {
      setLoading(false);
    }

    if (result.success) {
      toast.success('Admin login successful!');
      navigate('/admin');
    } else {
      toast.error(result.message || 'OTP verification failed');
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
        padding: '20px',
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        style={{
          background: 'var(--bg-white)',
          borderRadius: 'var(--radius)',
          boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
          width: '100%',
          maxWidth: '400px',
          overflow: 'hidden',
        }}
      >
        <div style={{ background: 'var(--bg-dark)', padding: '28px', textAlign: 'center' }}>
          <div style={{ marginBottom: 12 }}>
            <Logo variant="onDark" size={24} />
          </div>
          <h1 style={{ color: 'var(--text-white)', fontSize: '22px', fontWeight: 700 }}>
            {step === 1 ? 'Admin Panel' : 'Verify OTP'}
          </h1>
          <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: '13px', marginTop: '4px' }}>
            {step === 1
              ? 'Apna Optician Administration'
              : via === 'totp'
                ? 'Enter the 6-digit code from your authenticator app'
                : `Enter the 6-digit code sent to ${email}`}
          </p>
        </div>

        {step === 1 ? (
          <form onSubmit={handleSubmit} style={{ padding: '32px' }}>
            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, marginBottom: '6px' }}>Email</label>
              <div style={{ position: 'relative' }}>
                <FiMail
                  style={{
                    position: 'absolute',
                    left: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-light)',
                  }}
                />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Admin email"
                  className="input"
                  style={{ paddingLeft: '38px' }}
                />
              </div>
            </div>
            <div style={{ marginBottom: '24px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, marginBottom: '6px' }}>
                Password
              </label>
              <div style={{ position: 'relative' }}>
                <FiLock
                  style={{
                    position: 'absolute',
                    left: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-light)',
                  }}
                />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onPaste={(e) => e.preventDefault()}
                  placeholder="Password"
                  className="input"
                  style={{ paddingLeft: '38px' }}
                />
              </div>
            </div>
            <button type="submit" disabled={loading} className="btn btn-primary btn-block btn-lg">
              {loading ? (
                <div className="spinner" style={{ width: '18px', height: '18px', borderWidth: '2px' }} />
              ) : (
                'Login'
              )}
            </button>
          </form>
        ) : (
          <form onSubmit={handleOTPSubmit} style={{ padding: '32px' }}>
            <div style={{ marginBottom: '24px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, marginBottom: '6px' }}>
                Enter OTP
              </label>
              <div style={{ position: 'relative' }}>
                <FiKey
                  style={{
                    position: 'absolute',
                    left: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-light)',
                  }}
                />
                <input
                  type="text"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit OTP"
                  className="input"
                  style={{ paddingLeft: '38px', letterSpacing: '8px', fontSize: '18px', fontWeight: 600 }}
                  maxLength={6}
                  autoFocus
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="one-time-code"
                  onPaste={(e) => e.preventDefault()}
                />
              </div>
            </div>
            {devCode ? (
              <div
                style={{
                  background: 'var(--warning-light)',
                  color: 'var(--warning)',
                  border: '1px solid rgba(176, 110, 0, 0.25)',
                  borderRadius: 'var(--radius-md)',
                  padding: '10px 12px',
                  fontSize: '12.5px',
                  lineHeight: 1.5,
                  marginBottom: '14px',
                }}
              >
                {/* The sentence comes from the SERVER, because it is the only
                    side that knows which of the two things happened: no mail
                    transport at all, or a transport that refused the send
                    (wrong credentials, blocked port). This copy said "not
                    configured" for both, which sent the reader looking for a
                    missing SMTP block while the real fault was a bad app
                    password. */}
                <div style={{ marginBottom: 6 }}>
                  {notice || 'Email could not be delivered from this server, so the code is shown here instead.'}
                </div>
                <div>
                  Code: <strong style={{ letterSpacing: 2, fontFamily: 'var(--font-mono)' }}>{devCode}</strong>
                </div>
              </div>
            ) : notice ? (
              <p style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '14px' }}>{notice}</p>
            ) : null}

            <button
              type="submit"
              disabled={loading}
              className="btn btn-primary btn-block btn-lg"
              style={{ marginBottom: '12px' }}
            >
              {loading ? (
                <div className="spinner" style={{ width: '18px', height: '18px', borderWidth: '2px' }} />
              ) : (
                'Verify & Login'
              )}
            </button>
            <button
              type="button"
              onClick={handleResend}
              disabled={resending || resendIn > 0}
              className="btn btn-outline btn-block"
              style={{ marginBottom: '8px' }}
            >
              {resendIn > 0 ? `Resend code in ${resendIn}s` : resending ? 'Sending…' : 'Resend code'}
            </button>
            <button type="button" onClick={() => setStep(1)} className="btn btn-outline btn-block">
              Back to Login
            </button>
          </form>
        )}
      </motion.div>
    </div>
  );
};

export default AdminLogin;
