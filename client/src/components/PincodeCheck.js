import React, { useState } from 'react';
import axios from 'axios';

export default function PincodeCheck() {
  const [pin, setPin] = useState('');
  const [msg, setMsg] = useState('');

  const check = async (e) => {
    e.preventDefault();
    try {
      const { data } = await axios.get(`/api/engagement/delivery-check/${encodeURIComponent(pin)}`);
      setMsg(data.message);
    } catch (err) {
      setMsg(err.response?.data?.message || 'Could not check right now.');
    }
  };

  return (
    <form onSubmit={check} style={{ margin: '14px 0' }}>
      <input
        aria-label="Delivery pincode"
        placeholder="Delivery pincode"
        inputMode="numeric"
        maxLength={6}
        value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
        style={{ padding: 10, marginRight: 8, width: 170 }}
      />
      <button className="btn">Check delivery</button>
      <p role="status">{msg}</p>
    </form>
  );
}
