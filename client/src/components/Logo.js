import React from 'react';

/*
 * The Apna Optician lockup — THE complete supplied logo, mark and wordmark
 * together, exactly as designed. An earlier pass faked a dark-variant by
 * clipping the svg with clip-path: that is not how a supplied logo is used,
 * and it is gone. The art itself carries the two-tone wordmark (petrol
 * "apna", azure "optician") and the lens-pin mark; the SVG's white page plate
 * was stripped at asset time so transparency is real.
 *
 * On navy glass surfaces (header, login heads, admin rail) the lockup sits on
 * a light chip of its own radius — a frame, never a recolor.
 */
export default function Logo({
  variant = 'onLight',
  size = 26,
  showWordmark = true,
  tagline = false,
  gap = 10,
  style,
}) {
  const h = Math.max(size, 18);
  const subColor = variant === 'onDark' ? 'rgba(255,255,255,0.68)' : 'var(--text-secondary)';

  if (!showWordmark) {
    return (
      <img
        src="/favicon-192.png"
        alt="Apna Optician"
        style={{ height: h, width: 'auto', display: 'block', ...(style || {}) }}
      />
    );
  }

  return (
    <span
      style={{
        display: 'inline-flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: tagline ? 5 : 0,
        lineHeight: 1,
        ...style,
      }}
    >
      <span
        style={
          variant === 'onDark'
            ? {
                display: 'inline-flex',
                background: '#ffffff',
                borderRadius: 999,
                padding: '7px 15px',
                border: '1px solid rgba(255,255,255,0.85)',
              }
            : { display: 'inline-flex' }
        }
      >
        <img
          src="/logo.png"
          alt="Apna Optician"
          style={{ height: h, width: 'auto', maxWidth: '100%', objectFit: 'contain', display: 'block' }}
        />
      </span>
      {tagline && (
        <span
          style={{
            fontFamily: "'IBM Plex Mono', ui-monospace, Menlo, monospace",
            fontSize: Math.max(9, h * 0.33),
            letterSpacing: '0.16em',
            textTransform: 'lowercase',
            fontWeight: 500,
            color: subColor,
            paddingLeft: 14,
          }}
        >
          eyewear, ground to your numbers
        </span>
      )}
    </span>
  );
}
