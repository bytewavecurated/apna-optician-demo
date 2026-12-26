import React, { useState } from 'react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import axios from 'axios';

export default function BookAppointment() {
  const [form, setForm] = useState({ type: 'eye-test', name: '', phone: '', pincode: '', date: '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await axios.post('/api/engagement/appointments', form);
      setMsg(data.message);
    } catch (err) {
      setMsg(err.response?.data?.message || 'Something went wrong. Please try again.');
    }
    setBusy(false);
  };

  const field = (label, key, props) => (
    <label style={{ display: 'block', marginBottom: 12 }}>
      {label}
      <input
        required
        value={form[key]}
        onChange={set(key)}
        style={{ display: 'block', width: '100%', padding: 10 }}
        {...props}
      />
    </label>
  );

  return (
    <>
      <Header />
      <div className="container" style={{ maxWidth: 480, padding: '32px 16px' }}>
        <h1>Book an eye test or store visit</h1>
        <form onSubmit={submit}>
          <label style={{ display: 'block', marginBottom: 12 }}>
            I want
            <select value={form.type} onChange={set('type')} style={{ display: 'block', width: '100%', padding: 10 }}>
              <option value="eye-test">An eye test</option>
              <option value="store-visit">A store visit</option>
            </select>
          </label>
          {field('Name', 'name', { maxLength: 80 })}
          {field('Mobile number', 'phone', { inputMode: 'numeric', pattern: '[6-9][0-9]{9}', maxLength: 10 })}
          {field('Pincode', 'pincode', { inputMode: 'numeric', pattern: '[1-9][0-9]{5}', maxLength: 6 })}
          {field('Preferred date', 'date', { type: 'date' })}
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Sending…' : 'Request appointment'}
          </button>
        </form>
        <p role="status">{msg}</p>
      </div>
      <Footer />
    </>
  );
}
