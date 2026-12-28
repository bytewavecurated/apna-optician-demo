import React, { useEffect, useState } from 'react';
import api from '../services/api';

/* One opt-in, off until the customer ticks it. */
function Consent({ path, label }) {
  const [optIn, setOptIn] = useState(null);
  useEffect(() => {
    api
      .get(path)
      .then((r) => setOptIn(r.data.optIn))
      .catch(() => setOptIn(null));
  }, [path]);
  if (optIn === null) return null;

  const change = (e) => {
    const next = e.target.checked;
    api.put(path, { optIn: next }).then(() => setOptIn(next));
  };

  return (
    <label style={{ display: 'block', margin: '12px 0' }}>
      <input type="checkbox" checked={optIn} onChange={change} /> {label}
    </label>
  );
}

export default function WhatsAppConsent() {
  return (
    <>
      <Consent path="/engagement/whatsapp-consent" label="Send my order updates on WhatsApp" />
      <Consent path="/engagement/reorder-consent" label="Email me when my contact lenses may be running out" />
    </>
  );
}
