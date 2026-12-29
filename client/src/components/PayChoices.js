import React, { useCallback, useEffect, useState } from 'react';
import api from '../services/api';

const loadRazorpay = () =>
  new Promise((resolve, reject) => {
    if (window.Razorpay) return resolve();
    const tag = document.createElement('script');
    tag.src = 'https://checkout.razorpay.com/v1/checkout.js';
    tag.onload = resolve;
    tag.onerror = reject;
    document.body.appendChild(tag);
  });

/* Orders whose final price is ready and waiting for the buyer. */
export default function PayChoices() {
  const [orders, setOrders] = useState([]);
  const [now, setNow] = useState(Date.now());
  const [note, setNote] = useState('');

  const load = useCallback(
    () =>
      api
        .get('/engagement/pay-choices')
        .then((r) => setOrders(r.data.orders))
        .catch(() => {}),
    []
  );
  useEffect(() => {
    load();
    const clock = setInterval(() => setNow(Date.now()), 1000);
    const poll = setInterval(load, 30000);
    return () => {
      clearInterval(clock);
      clearInterval(poll);
    };
  }, [load]);

  const run = async (work) => {
    try {
      await work();
    } catch (err) {
      setNote(err.response?.data?.message || 'That did not work. Please try again.');
    }
    load();
  };

  const payOnline = (order) =>
    run(async () => {
      const { data } = await api.post(`/engagement/pay-choices/${order._id}`, { choice: 'online' });
      if (data.paid) return;
      await loadRazorpay();
      new window.Razorpay({
        key: data.gateway.key,
        order_id: data.gateway.orderId,
        amount: data.gateway.amount,
        name: 'Apna Optician',
        handler: (r) =>
          run(() =>
            api.post(`/engagement/pay-choices/${order._id}/confirm`, {
              paymentId: r.razorpay_payment_id,
              signature: r.razorpay_signature,
            })
          ),
      }).open();
    });

  return (
    <div role="status">
      {note && <p>{note}</p>}
      {orders.map((o) => {
        const left = Math.max(0, Math.round((new Date(o.payChoice.deadline) - now) / 1000));
        return (
          <div key={o._id} style={{ border: '2px solid #0586c8', borderRadius: 10, padding: 14, margin: '12px 0' }}>
            <p>
              <strong>{o.orderNumber}</strong>: final price ₹{o.totalAmount} by cash on delivery, or ₹
              {o.totalAmount - (o.codFee || 0)} online. {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}{' '}
              left.
            </p>
            <button className="btn btn-primary" onClick={() => payOnline(o)}>
              Pay online
            </button>{' '}
            <button
              className="btn"
              onClick={() => run(() => api.post(`/engagement/pay-choices/${o._id}`, { choice: 'cod' }))}
            >
              Cash on delivery
            </button>{' '}
            <button
              className="btn"
              onClick={() => window.confirm('Cancel this order?') && run(() => api.put(`/orders/${o._id}/cancel`))}
            >
              Cancel order
            </button>
          </div>
        );
      })}
    </div>
  );
}
