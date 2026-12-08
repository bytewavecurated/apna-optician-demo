import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FiUser, FiMail, FiLock, FiPhone, FiEye, FiEyeOff } from 'react-icons/fi';
import { motion } from 'framer-motion';
import { useAuth } from '../contexts/AuthContext';
import Header from '../components/Header';
import Footer from '../components/Footer';

const Register = () => {
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    _company: '',
    dob: '',
    guardianName: '',
    guardianEmail: '',
    guardianConsent: false,
    password: '',
    confirmPassword: '',
  });
  /*
   * Age is computed client-side ONLY to shape the form (show guardian fields,
   * block obviously-under-13 early). None of it is a decision: the server
   * re-derives everything from the date with its own validator, because a
   * browser can type anything into its own clock.
   */
  const ageOf = (iso) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return null;
    const d = new Date(`${iso}T00:00:00Z`);
    if (Number.isNaN(d.getTime()) || d.getTime() > Date.now()) return null;
    let a = new Date().getUTCFullYear() - d.getUTCFullYear();
    const now = new Date();
    const passed =
      now.getUTCMonth() > d.getUTCMonth() ||
      (now.getUTCMonth() === d.getUTCMonth() && now.getUTCDate() >= d.getUTCDate());
    if (!passed) a -= 1;
    return a >= 0 && a < 130 ? a : null;
  };
  const age = ageOf(formData.dob);
  const isMinor = age !== null && age < 18;
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({});
  const { register } = useAuth();
  const navigate = useNavigate();

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
    if (errors[e.target.name]) {
      setErrors({ ...errors, [e.target.name]: '' });
    }
  };

  const validate = () => {
    const newErrors = {};
    if (!formData.name.trim()) newErrors.name = 'Name is required';
    if (!formData.email.trim()) newErrors.email = 'Email is required';
    else if (!/\S+@\S+\.\S+/.test(formData.email)) newErrors.email = 'Enter a valid email';
    if (!formData.phone.trim()) newErrors.phone = 'Phone is required';
    if (!formData.dob) newErrors.dob = 'Date of birth is required';
    else if (ageOf(formData.dob) === null) newErrors.dob = 'Enter a real past date';
    else if (ageOf(formData.dob) < 13)
      newErrors.dob = 'Accounts need age 13+ - a parent/guardian can register for a younger wearer later';
    else if (ageOf(formData.dob) < 18) {
      if (!formData.guardianName.trim()) newErrors.guardianName = 'Guardian name is required for under-18 accounts';
      if (!/\S+@\S+\.\S+/.test(formData.guardianEmail)) newErrors.guardianEmail = 'A valid guardian email is required';
      if (!formData.guardianConsent) newErrors.guardianConsent = 'Guardian consent is required to create this account';
    } else if (!/^\d{10}$/.test(formData.phone)) newErrors.phone = 'Enter a valid 10-digit phone number';
    if (!formData.password) newErrors.password = 'Password is required';
    else if (formData.password.length < 8) newErrors.password = 'Use 8+ characters with upper, lower and a number';
    if (formData.password !== formData.confirmPassword) newErrors.confirmPassword = 'Passwords do not match';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validate()) return;
    setLoading(true);
    const { confirmPassword, ...submitData } = formData;
    const result = await register(submitData);
    setLoading(false);
    if (result.success) {
      navigate('/');
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Header />
      <main
        style={{
          flex: 1,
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
            <h1 style={{ color: 'var(--text-white)', fontSize: '22px', fontWeight: 700 }}>Create Account</h1>
            <p style={{ color: 'rgba(255,255,255,0.8)', fontSize: '13px', marginTop: '4px' }}>
              Sign up and start shopping for eyewear
            </p>
          </div>

          <form onSubmit={handleSubmit} style={{ padding: '32px' }}>
            {/* classic honeypot (attack 26 cheap-half): invisible to people,
                  irresistible to naive scripts; the server answers filled
                  submissions with a fake success and creates nothing */}
            <div
              aria-hidden="true"
              style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, overflow: 'hidden' }}
            >
              <label>
                Company website
                <input
                  type="text"
                  name="_company"
                  tabIndex={-1}
                  autoComplete="off"
                  value={formData._company}
                  onChange={handleChange}
                />
              </label>
            </div>
            <div style={{ marginBottom: '16px' }}>
              <label
                style={{
                  display: 'block',
                  fontSize: '13px',
                  fontWeight: 500,
                  color: 'var(--text-secondary)',
                  marginBottom: '6px',
                }}
              >
                Full Name
              </label>
              <div style={{ position: 'relative' }}>
                <FiUser
                  style={{
                    position: 'absolute',
                    left: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-light)',
                    fontSize: '16px',
                  }}
                />
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleChange}
                  placeholder="Enter your full name"
                  className={`input ${errors.name ? 'input-error' : ''}`}
                  style={{ paddingLeft: '38px' }}
                />
              </div>
              {errors.name && <span className="error-text">{errors.name}</span>}
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label
                style={{
                  display: 'block',
                  fontSize: '13px',
                  fontWeight: 500,
                  color: 'var(--text-secondary)',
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
                    color: 'var(--text-light)',
                    fontSize: '16px',
                  }}
                />
                <input
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleChange}
                  placeholder="Enter your email"
                  className={`input ${errors.email ? 'input-error' : ''}`}
                  style={{ paddingLeft: '38px' }}
                />
              </div>
              {errors.email && <span className="error-text">{errors.email}</span>}
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label
                style={{
                  display: 'block',
                  fontSize: '13px',
                  fontWeight: 500,
                  color: 'var(--text-secondary)',
                  marginBottom: '6px',
                }}
              >
                Phone Number
              </label>
              <div style={{ position: 'relative' }}>
                <FiPhone
                  style={{
                    position: 'absolute',
                    left: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-light)',
                    fontSize: '16px',
                  }}
                />
                <input
                  type="tel"
                  name="phone"
                  value={formData.phone}
                  onChange={handleChange}
                  placeholder="10-digit mobile number"
                  className={`input ${errors.phone ? 'input-error' : ''}`}
                  style={{ paddingLeft: '38px' }}
                />
              </div>
              {errors.phone && <span className="error-text">{errors.phone}</span>}
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, marginBottom: '6px' }}>
                Date of birth <span style={{ color: 'var(--danger)' }}>*</span>
              </label>
              <input
                type="date"
                name="dob"
                value={formData.dob}
                onChange={handleChange}
                max={new Date().toISOString().slice(0, 10)}
                className={`input ${errors.dob ? 'input-error' : ''}`}
              />
              {errors.dob && <span className="error-text">{errors.dob}</span>}
              {age !== null && age < 18 && age >= 13 && !errors.dob && (
                <>
                  <div style={{ height: '12px' }} />
                  <div
                    style={{
                      fontSize: '12.5px',
                      color: 'var(--text-secondary)',
                      background: 'var(--brand-tint)',
                      borderRadius: 'var(--radius-sm)',
                      padding: '8px 10px',
                      marginBottom: '10px',
                    }}
                  >
                    Under-18 accounts keep order history with a guardian copied, never receive marketing, and cannot buy
                    contact lenses or use face analysis.
                  </div>
                  <input
                    type="text"
                    name="guardianName"
                    value={formData.guardianName}
                    onChange={handleChange}
                    placeholder="Parent / guardian name"
                    className={`input ${errors.guardianName ? 'input-error' : ''}`}
                    style={{ marginBottom: '10px' }}
                  />
                  {errors.guardianName && <span className="error-text">{errors.guardianName}</span>}
                  <input
                    type="email"
                    name="guardianEmail"
                    value={formData.guardianEmail}
                    onChange={handleChange}
                    placeholder="Parent / guardian email (gets a copy of the consent)"
                    className={`input ${errors.guardianEmail ? 'input-error' : ''}`}
                    style={{ marginBottom: '10px' }}
                  />
                  {errors.guardianEmail && <span className="error-text">{errors.guardianEmail}</span>}
                  <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, marginBottom: 4 }}>
                    <input
                      type="checkbox"
                      checked={formData.guardianConsent}
                      onChange={(e) => setFormData({ ...formData, guardianConsent: e.target.checked })}
                      style={{ marginTop: 3 }}
                    />
                    <span>
                      I am the parent/guardian and consent to Apna Optician processing this minor&apos;s order data
                      under the DPDP Act. Consent can be withdrawn any time from the account.
                    </span>
                  </label>
                  {errors.guardianConsent && <span className="error-text">{errors.guardianConsent}</span>}
                </>
              )}
            </div>

            <div style={{ marginBottom: '16px' }}>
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
                    fontSize: '16px',
                  }}
                />
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  value={formData.password}
                  onChange={handleChange}
                  placeholder="Create a password"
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
                Confirm Password
              </label>
              <div style={{ position: 'relative' }}>
                <FiLock
                  style={{
                    position: 'absolute',
                    left: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-light)',
                    fontSize: '16px',
                  }}
                />
                <input
                  type="password"
                  name="confirmPassword"
                  value={formData.confirmPassword}
                  onChange={handleChange}
                  placeholder="Confirm your password"
                  className={`input ${errors.confirmPassword ? 'input-error' : ''}`}
                  style={{ paddingLeft: '38px' }}
                />
              </div>
              {errors.confirmPassword && <span className="error-text">{errors.confirmPassword}</span>}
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
                'Create Account'
              )}
            </button>

            <p style={{ textAlign: 'center', fontSize: '13px', color: 'var(--text-secondary)' }}>
              Already have an account?{' '}
              <Link to="/login" style={{ color: 'var(--primary)', fontWeight: 600 }}>
                Login
              </Link>
            </p>
          </form>
        </motion.div>
      </main>
      <Footer />
    </div>
  );
};

export default Register;
