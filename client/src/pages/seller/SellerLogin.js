import React, { useEffect, useState } from 'react';
import DevCodeNotice from '../../components/DevCodeNotice';
import { Link, useNavigate } from 'react-router-dom';
import { FiMail, FiLock, FiEye, FiEyeOff, FiKey } from 'react-icons/fi';
import { motion } from 'framer-motion';
import { useAuth } from '../../contexts/AuthContext';
import toast from 'react-hot-toast';
import api from '../../services/api';
import Logo from '../../components/Logo';

const SellerLogin = () => {
  const [step, setStep] = useState(1); // 1: email/password, 2: OTP
  const [devCode, setDevCode] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  /* Seconds until a new code may be asked for. The server enforces the same
     window; this only stops the button being pressed into a refusal. */
  const [resendIn, setResendIn] = useState(0);
  const [resending, setResending] = useState(false);
  const [mfaTicket, setMfaTicket] = useState(null);
  const [sellerId, setSellerId] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({});
  const { sellerLogin, verifySellerLoginOTP } = useAuth();
  const navigate = useNavigate();

  const validate = () => {
    const newErrors = {};
    if (!email.trim()) newErrors.email = 'Email is required';
    if (!password) newErrors.password = 'Password is required';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (step === 1) {
      if (!validate()) return;
      setLoading(true);
      const result = await sellerLogin(email, password);
      setLoading(false);

      if (result.success) {
        if (result.requiresOTP) {
          setMfaTicket(result.mfaTicket || null);
          setDevCode(result.devCode || null);
          setStep(2);
          setSellerId(result.sellerId);
          toast.success('OTP sent to your email');
        } else if (result.token) {
          navigate('/seller/dashboard');
        }
      } else {
        toast.error(result.message || 'Login failed');
      }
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
      const res = await api.post('/seller/resend-login-otp', { sellerId });
      toast.success(res.data?.message || 'A new code is on its way.');
      /* In demo the server hands the new code straight back, so the screen shows
         the one that actually works - the old code is dead the moment this runs. */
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
    const result = await verifySellerLoginOTP(sellerId, otp, mfaTicket || undefined);
    setLoading(false);

    if (result.success) {
      toast.success('Seller login successful!');
      navigate('/seller/dashboard');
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
        background: 'var(--bg-primary)',
        padding: '20px',
      }}
    >
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="auth-card"
        style={{
          background: 'var(--bg-white)',
          borderRadius: 'var(--radius-md)',
          boxShadow: 'var(--shadow-lg)',
          width: '100%',
          maxWidth: '420px',
          overflow: 'hidden',
        }}
      >
        <div className="auth-head" style={{ background: 'var(--bg-dark)', padding: '24px 32px' }}>
          <div style={{ marginBottom: 10 }}>
            <Logo variant="onDark" size={22} />
          </div>
          <h1 style={{ color: 'var(--text-white)', fontSize: '22px', fontWeight: 700 }}>
            {step === 1 ? 'Seller Login' : 'Verify OTP'}
          </h1>
          <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: '13px', marginTop: '4px' }}>
            {step === 1 ? 'Access your seller dashboard' : `Enter the 6-digit OTP sent to ${email}`}
          </p>
        </div>

        {step === 1 ? (
          <form onSubmit={handleSubmit} style={{ padding: '32px' }}>
            <div style={{ marginBottom: '20px' }}>
              <label
                style={{
                  display: 'block',
                  fontSize: '13px',
                  fontWeight: 500,
                  color: 'var(--text-secondary)',
                  marginBottom: '6px',
                }}
              >
                Email
              </label>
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
                  placeholder="Seller email"
                  className={`input ${errors.email ? 'input-error' : ''}`}
                  style={{ paddingLeft: '38px' }}
                />
              </div>
              {errors.email && <span className="error-text">{errors.email}</span>}
            </div>
            <div style={{ marginBottom: '20px' }}>
              <label
                style={{
                  display: 'block',
                  fontSize: '13px',
                  fontWeight: 500,
                  color: 'var(--text-secondary)',
                  marginBottom: '6px',
                }}
              >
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
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className={`input ${errors.password ? 'input-error' : ''}`}
                  style={{ paddingLeft: '38px', paddingRight: '38px' }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  style={{
                    position: 'absolute',
                    right: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-light)',
                    cursor: 'pointer',
                  }}
                >
                  {showPassword ? <FiEyeOff size={16} /> : <FiEye size={16} />}
                </button>
              </div>
              {errors.password && <span className="error-text">{errors.password}</span>}
            </div>
            <button
              type="submit"
              disabled={loading}
              className="btn btn-primary btn-block btn-lg"
              style={{ marginBottom: '16px' }}
            >
              {loading ? (
                <div className="spinner" style={{ width: '18px', height: '18px', borderWidth: '2px' }} />
              ) : (
                'Login'
              )}
            </button>
            <p style={{ textAlign: 'center', fontSize: '13px', color: 'var(--text-secondary)' }}>
              New seller?{' '}
              <Link to="/seller/register" style={{ color: 'var(--primary)', fontWeight: 600 }}>
                Register here
              </Link>
            </p>
            <p style={{ textAlign: 'center', fontSize: '13px', color: 'var(--text-secondary)', marginTop: '8px' }}>
              <Link to="/login" style={{ color: 'var(--text-light)' }}>
                User Login
              </Link>
            </p>
          </form>
        ) : (
          <form onSubmit={handleOTPSubmit} style={{ padding: '32px' }}>
            <DevCodeNotice code={devCode} />
            <div style={{ marginBottom: '24px' }}>
              <label
                style={{
                  display: 'block',
                  fontSize: '13px',
                  fontWeight: 500,
                  color: 'var(--text-secondary)',
                  marginBottom: '6px',
                }}
              >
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
            <button type="button" onClick={() => setStep(1)} className="btn btn-outline btn-block">
              Back to Login
            </button>

            <p style={{ textAlign: 'center', fontSize: 13, marginTop: 12, color: 'var(--text-light)' }}>
              Didn&apos;t receive the code?{' '}
              <button
                type="button"
                onClick={handleResend}
                disabled={resending || resendIn > 0}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  cursor: resendIn > 0 ? 'default' : 'pointer',
                  color: resendIn > 0 ? 'var(--text-light)' : 'var(--primary)',
                  fontWeight: 600,
                  font: 'inherit',
                }}
              >
                {resendIn > 0 ? `Resend in ${resendIn}s` : resending ? 'Sending…' : 'Resend code'}
              </button>
            </p>
          </form>
        )}
      </motion.div>
    </div>
  );
};

export default SellerLogin;
