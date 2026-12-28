import React, { useEffect, useState } from 'react';
import api from '../services/api';

export default function WhatsAppConsent() {
  const [optIn, setOptIn] = useState(null);
  useEffect(() => {
    api
      .get('/engagement/whatsapp-consent')
      .then((r) => setOptIn(r.data.optIn))
      .catch(() => setOptIn(null));
  }, []);
  if (optIn === null) return null;

  const change = (e) => {
    const next = e.target.checked;
    api.put('/engagement/whatsapp-consent', { optIn: next }).then(() => setOptIn(next));
  };

  return (
    <label style={{ display: 'block', margin: '12px 0' }}>
      <input type="checkbox" checked={optIn} onChange={change} /> Send my order updates on WhatsApp
    </label>
  );
}
