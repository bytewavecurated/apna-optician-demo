import React, { useEffect, useState } from 'react';
import api from '../services/api';

export default function LensAverages({ productId }) {
  const [options, setOptions] = useState([]);
  useEffect(() => {
    api
      .get(`/engagement/lens-options/${productId}`)
      .then((r) => setOptions(r.data.options))
      .catch(() => setOptions([]));
  }, [productId]);
  if (!options.length) return null;
  return (
    <div style={{ margin: '12px 0' }}>
      <strong>Lens types from our sellers (average price, before material and coating)</strong>
      {options.map((o) => (
        <div key={o.type}>
          {o.type.replace('-', ' ')}: about ₹{o.price}
        </div>
      ))}
    </div>
  );
}
