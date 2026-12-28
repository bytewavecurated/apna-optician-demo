import React, { useState } from 'react';

const TYPES = ['single-vision', 'bifocal', 'progressive', 'reading', 'computer'];

/* A seller ticks the lens types they make by giving each one a price. */
export default function LensPrices({ row, onSave }) {
  const [prices, setPrices] = useState(row.lensPrices || {});
  return (
    <details style={{ marginTop: 6 }}>
      <summary>Lens types and prices</summary>
      {TYPES.map((type) => (
        <label key={type} style={{ display: 'flex', gap: 8, justifyContent: 'space-between', margin: '4px 0' }}>
          {type.replace('-', ' ')}
          <input
            type="number"
            min="1"
            placeholder="₹"
            value={prices[type] ?? ''}
            onChange={(e) => setPrices({ ...prices, [type]: e.target.value })}
            style={{ width: 90 }}
          />
        </label>
      ))}
      <button type="button" className="btn" onClick={() => onSave(prices)}>
        Save lens prices
      </button>
    </details>
  );
}
