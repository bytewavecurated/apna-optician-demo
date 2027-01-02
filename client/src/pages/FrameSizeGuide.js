import React, { useState } from 'react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import { Link } from 'react-router-dom';
import useSeo from '../utils/seo';

/* Typical frame ranges in millimetres: a starting point, not a fitting. */
const sizeFor = (width) => {
  if (width < 130) return { name: 'Small', lens: '47–50', bridge: '16–18', temple: '135–140' };
  if (width < 140) return { name: 'Medium', lens: '50–53', bridge: '17–19', temple: '140–145' };
  return { name: 'Large', lens: '53–58', bridge: '18–21', temple: '145–150' };
};

export default function FrameSizeGuide() {
  useSeo({ title: 'Frame size guide', description: 'Find your spectacle frame size from your face width.' });
  const [mm, setMm] = useState('');
  const width = Number(mm);
  const size = width >= 110 && width <= 170 ? sizeFor(width) : null;

  return (
    <>
      <Header />
      <div className="container card" style={{ maxWidth: 520, margin: '24px auto', padding: 24 }}>
        <h1 style={{ fontSize: 22, marginBottom: 10 }}>Find your frame size</h1>
        <p>Hold a ruler under your eyes and measure your face from temple to temple, in millimetres.</p>
        <label htmlFor="face-width" style={{ display: 'block', marginTop: 16, fontWeight: 600 }}>
          Face width (mm)
        </label>
        <input
          id="face-width"
          type="number"
          inputMode="numeric"
          value={mm}
          onChange={(e) => setMm(e.target.value)}
          style={{ display: 'block', width: '100%', padding: 10, margin: '6px 0 16px' }}
        />
        <div role="status">
          {size ? (
            <p>
              <strong>{size.name}</strong>: lens {size.lens} mm, bridge {size.bridge} mm, arm {size.temple} mm.
            </p>
          ) : (
            mm && <p>Enter a width between 110 and 170 mm.</p>
          )}
        </div>
        <p>
          <Link to="/products">Browse frames</Link>
        </p>
      </div>
      <Footer />
    </>
  );
}
