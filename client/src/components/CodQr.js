import React, { useEffect, useState } from 'react';
import api from '../services/api';

/* Shown to the delivery partner at the door for a cash-on-delivery order. */
export default function CodQr({ orderId }) {
  const [qr, setQr] = useState(null);
  const [left, setLeft] = useState(0);
  const [note, setNote] = useState('');

  const show = async () => {
    setNote('');
    try {
      const { data } = await api.post(`/cod/${orderId}/qr`);
      if (data.paid) setNote('Payment received. You can complete the delivery.');
      else setQr(data);
    } catch (err) {
      setNote(err.response?.data?.message || 'Could not create the QR code.');
    }
  };

  useEffect(() => {
    if (!qr) return undefined;
    let ticks = 0;
    const timer = setInterval(async () => {
      const seconds = Math.max(0, Math.round((new Date(qr.expiresAt) - Date.now()) / 1000));
      setLeft(seconds);
      ticks += 1;
      if (ticks % 5 && seconds) return;
      const paid = await api
        .get(`/cod/${orderId}/qr`)
        .then((r) => r.data.paid)
        .catch(() => false);
      if (paid || !seconds) {
        setQr(null);
        setNote(paid ? 'Payment received. You can complete the delivery.' : 'QR expired. Create a new one.');
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [qr, orderId]);

  return (
    <div style={{ width: '100%', textAlign: 'center' }}>
      {qr ? (
        <>
          <img src={qr.image} alt="Payment QR code" style={{ width: 260, maxWidth: '100%' }} />
          <p>
            Expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
          </p>
        </>
      ) : (
        <button type="button" className="btn" onClick={show}>
          Arrived: show payment QR (COD)
        </button>
      )}
      <p role="status">{note}</p>
    </div>
  );
}
