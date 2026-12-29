import React, { useEffect, useState } from 'react';
import { orders } from '../services/api';

/* When lens prices are set after a seller is assigned, the cart says so and
   shows the same figure checkout will. */
export default function EstimateNote({ items }) {
  const [quote, setQuote] = useState(null);
  const key = JSON.stringify(
    (items || []).map((i) => ({
      product: i.product?._id || i.product,
      quantity: i.quantity,
      lens: i.lens || i.lensConfiguration,
    }))
  );
  useEffect(() => {
    const lines = JSON.parse(key);
    if (!lines.length) return;
    orders
      .quote({ items: lines, paymentMethod: 'cod' })
      .then((r) => setQuote(r.data))
      .catch(() => setQuote(null));
  }, [key]);
  const charges = quote?.charges || quote;
  if (!charges?.deferred) return null;
  return (
    <p style={{ fontSize: 13, lineHeight: 1.5 }}>
      Lens prices here are estimates. Checkout shows the average seller price, and the final price is set when a seller
      is assigned.
    </p>
  );
}
