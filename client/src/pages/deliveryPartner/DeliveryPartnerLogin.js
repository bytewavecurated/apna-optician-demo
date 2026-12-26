import { useState } from 'react';
import DevCodeNotice from '../../components/DevCodeNotice';
import { useNavigate, Link } from 'react-router-dom';
import api, { deliveryPartner as deliveryApi } from '../../services/api';
import toast from 'react-hot-toast';
import { FiMail, FiLock, FiEye, FiEyeOff, FiKey, FiTruck } from 'react-icons/fi';
import { toastError } from '../../services/errors.js';
import Logo from '../../components/Logo';
import { useAuth } from '../../contexts/AuthContext';

const DeliveryPartnerLogin = () => {
  const [step, setStep] = useState(1);
  const [devCode, setDevCode] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [partnerId, setPartnerId] = useState(null);
  const [errors, setErrors] = useState({});
  const navigate = useNavigate();
  const { partnerLogin, partnerVerifyOTP } = useAuth();

  const validate = () => {
    const newErrors = {};
    if (!email.trim()) newErrors.email = 'Email is required';
    else if (!/\S+@\S+\.\S+/.test(email)) newErrors.email = 'Enter a valid email';
    if (!password) newErrors.password = 'Password is required';
    else if (password.length < 6) newErrors.password = 'Password must be at least 6 characters';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (step === 1) {
      if (!validate()) return;
      setLoading(true);
      try {
        // One sign-in attempt, through the context: the session has to be set in
        // React state, not just written into localStorage, or the dashboard
        // guard bounces a freshly signed-in partner back to this page. Asking the
        // server twice also meant a second OTP could be triggered.
        const result = await partnerLogin(email, password);
        if (result.requiresOTP) {
          setPartnerId(result.partnerId);
          setDevCode(result.devCode || null);
          setStep(2);
          toast.success('OTP sent to your email');
        } else if (result.success) {
          toast.success('Login successful!');
          navigate('/delivery-partner/dashboard');
        } else {
          toast.error(result.message || 'Login failed');
        }
      } catch (error) {
        toast.error(error.response?.data?.message || 'Login failed. Please try again.');
      }
      setLoading(false);
    }
  };

  const handleOTPSubmit = async (e) => {
    e.preventDefault();
    if (!otp || otp.length !== 6) {
      toast.error('Please enter a valid 6-digit OTP');
      return;
    }

    setLoading(true);
    try {
      /*
       * ONE call, not two.
       *
       * This used to POST /verify-login-otp directly and then call
       * partnerVerifyOTP, which POSTs the same endpoint again. The server clears
       * the code the moment it is used, so the second call always came back 400 -
       * and because it threw before navigate(), the partner saw "login successful"
       * and then stayed on the login screen. The context call is the one that
       * stores the session, so it is the only one needed.
       */
      const result = await partnerVerifyOTP(partnerId, otp);
      if (result?.success) {
        toast.success('Login successful!');
        navigate('/delivery-partner/dashboard');
      } else {
        toast.error(result?.message || 'OTP verification failed');
      }
    } catch (error) {
      toast.error(error.response?.data?.message || 'OTP verification failed');
    }
    setLoading(false);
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
      <div
        style={{
          background: 'var(--bg-white, #fff)',
          borderRadius: 'var(--radius)',
          boxShadow: '0 10px 40px rgba(0,0,0,0.15)',
          width: '100%',
          maxWidth: '420px',
          overflow: 'hidden',
        }}
      >
        <div style={{ background: 'var(--bg-dark)', padding: '26px 32px', textAlign: 'center' }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 10 }}>
            <Logo variant="onDark" size={22} />
          </div>
          <p style={{ color: 'rgba(255,255,255,0.8)', fontSize: '14px', margin: '4px 0 0' }}>
            {step === 1 ? 'Delivery Partner Login' : `Enter OTP sent to ${email}`}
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
                  color: 'var(--text-secondary, #555)',
                  marginBottom: '6px',
                }}
              >
                Email Address
              </label>
              <div style={{ position: 'relative' }}>
                <FiMail
                  style={{
                    position: 'absolute',
                    left: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-light, #999)',
                    fontSize: '16px',
                  }}
                />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your email"
                  className={`input ${errors.email ? 'input-error' : ''}`}
                  style={{
                    width: '100%',
                    padding: '12px 12px 12px 40px',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-md)',
                    fontSize: '14px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
              {errors.email && (
                <span style={{ color: 'var(--danger)', fontSize: '12px', marginTop: '4px', display: 'block' }}>
                  {errors.email}
                </span>
              )}
            </div>

            <div style={{ marginBottom: '24px' }}>
              <label
                style={{
                  display: 'block',
                  fontSize: '13px',
                  fontWeight: 500,
                  color: 'var(--text-secondary, #555)',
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
                    color: 'var(--text-light, #999)',
                    fontSize: '16px',
                  }}
                />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className={`input ${errors.password ? 'input-error' : ''}`}
                  style={{
                    width: '100%',
                    padding: '12px 40px 12px 40px',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-md)',
                    fontSize: '14px',
                    boxSizing: 'border-box',
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  style={{
                    position: 'absolute',
                    right: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-light, #999)',
                    padding: 0,
                  }}
                >
                  {showPassword ? <FiEyeOff size={16} /> : <FiEye size={16} />}
                </button>
              </div>
              {errors.password && (
                <span style={{ color: 'var(--danger)', fontSize: '12px', marginTop: '4px', display: 'block' }}>
                  {errors.password}
                </span>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="btn btn-primary btn-block btn-lg"
              style={{
                width: '100%',
                padding: '14px',
                background: loading ? 'var(--text-light)' : 'var(--primary)',
                color: 'var(--text-white)',
                border: 'none',
                borderRadius: 'var(--radius-md)',
                fontSize: '16px',
                fontWeight: 600,
                cursor: loading ? 'not-allowed' : 'pointer',
                marginBottom: '16px',
              }}
            >
              {loading ? 'Logging in...' : 'Login'}
            </button>

            <p style={{ textAlign: 'center', fontSize: '13px', color: 'var(--text-secondary, #757575)', margin: 0 }}>
              <Link to="/" style={{ color: 'var(--primary)', fontWeight: 600, textDecoration: 'none' }}>
                Back to Home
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
                  color: 'var(--text-secondary, #555)',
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
                    color: 'var(--text-light, #999)',
                    fontSize: '16px',
                  }}
                />
                <input
                  type="text"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit OTP"
                  className="input"
                  style={{
                    width: '100%',
                    padding: '12px 12px 12px 40px',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-md)',
                    fontSize: '18px',
                    fontWeight: 600,
                    letterSpacing: '8px',
                    boxSizing: 'border-box',
                  }}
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
              style={{
                width: '100%',
                padding: '14px',
                background: loading ? 'var(--text-light)' : 'var(--primary)',
                color: 'var(--text-white)',
                border: 'none',
                borderRadius: 'var(--radius-md)',
                fontSize: '16px',
                fontWeight: 600,
                cursor: loading ? 'not-allowed' : 'pointer',
                marginBottom: '16px',
              }}
            >
              {loading ? 'Verifying...' : 'Verify & Login'}
            </button>

            <button
              type="button"
              onClick={() => {
                setStep(1);
                setOtp('');
              }}
              className="btn btn-outline btn-block"
              style={{
                width: '100%',
                padding: '12px',
                background: 'transparent',
                color: 'var(--primary)',
                border: '1px solid var(--primary)',
                borderRadius: 'var(--radius-md)',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
                marginBottom: '16px',
              }}
            >
              Back to Login
            </button>

            <p style={{ textAlign: 'center', fontSize: '13px', color: 'var(--text-light, #999)', margin: 0 }}>
              Didn't receive OTP?{' '}
              <button
                type="button"
                onClick={async () => {
                  try {
                    /* The dedicated door: it enforces the 60-second wait per
                       partner and kills the previous code. Re-running the login
                       minted a second code without either. */
                    const res = await api.post('/delivery-partner/resend-login-otp', { partnerId });
                    toast.success(res.data?.message || 'OTP resent to your email');
                    if (res.data?.devCode) setDevCode(res.data.devCode);
                    setOtp('');
                  } catch (error) {
                    toastError(error, 'Failed to resend OTP');
                  }
                }}
                style={{
                  color: 'var(--primary)',
                  fontWeight: 600,
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  padding: 0,
                  fontSize: '13px',
                }}
              >
                Resend OTP
              </button>
            </p>
          </form>
        )}
      </div>
    </div>
  );
};

export default DeliveryPartnerLogin;
