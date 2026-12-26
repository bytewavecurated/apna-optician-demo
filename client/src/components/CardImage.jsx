import React, { useState } from 'react';

/**
 * An <img> that degrades with dignity.
 *
 * Marketplace images arrive from three places: Cloudinary (configured
 * deployments), local disk uploads (dev/staging fallbacks) and the seeded
 * catalogue's `/uploads/...` paths - and on a fresh install the latter two
 * point at files that do not exist yet (uploads/ is not in git on purpose).
 * A broken image icon is what turned every card on a new database into
 * alt-text soup: the screenshot this component exists to prevent. The
 * fallback is a quiet brand-tinted monogram of the product name - the same
 * visual language the brand rails use for logos - so the card still looks
 * like a product, not like an outage.
 *
 * Behaviour: the real src is tried FIRST and shown when it loads; onError
 * swaps to the monogram (never back, the store isn't going to warm mid-
 * browse). alt stays truthful for screen readers either way.
 */
/* Ask Cloudinary for a modern format, sensible quality and no more than 800px. */
const optimised = (url) =>
  /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/v\d+\//.test(url)
    ? url.replace('/image/upload/', '/image/upload/f_auto,q_auto,c_limit,w_800/')
    : url;

export default function CardImage({ src, alt = '', style = {}, imgStyle = {}, children = null, loading = 'lazy' }) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    const words = String(alt || '')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');
    return (
      <div
        style={{
          ...style,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--bg-subtle)',
        }}
        aria-hidden
      >
        {children}
        {!children && (
          <span
            style={{
              fontFamily: 'var(--font-body)',
              fontWeight: 800,
              fontSize: Math.max(14, Math.min(28, (parseInt(String(style.width || 120), 10) || 90) / 3.2)),
              color: 'var(--brand)',
              letterSpacing: '.04em',
              opacity: 0.5,
            }}
          >
            {words || 'OK'}
          </span>
        )}
      </div>
    );
  }
  /*
   * The caller's `style` is sizing, and it used to be applied ONLY to the
   * placeholder box - never to the <img>. So a caller asking for a 340px-tall
   * gallery slide got a wrapper with no height, an <img> at `height: 100%` of an
   * auto-height parent (which resolves to nothing), and a blank rectangle. The
   * thumbnails looked fine because they size themselves.
   *
   * The caller's style is merged into the image as well, with imgStyle last so a
   * caller can still override. `display: block` stops the inline-image baseline
   * gap from adding a few unexplained pixels under every photo.
   */
  return (
    <img
      src={optimised(src)}
      alt={alt}
      decoding="async"
      loading={loading}
      onError={() => setFailed(true)}
      className="product-image"
      style={{ ...style, display: 'block', width: '100%', height: '100%', objectFit: 'contain', ...imgStyle }}
    />
  );
}
