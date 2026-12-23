import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FiChevronLeft, FiChevronRight } from 'react-icons/fi';

/*
 * A product photo gallery, written from scratch.
 *
 * This replaced react-responsive-carousel, which measures its own height from the
 * first slide and writes that number INLINE onto the wrapper. When the measurement
 * lands before the photograph has decoded it writes 0, and the gallery becomes a
 * bordered white box with a working thumbnail strip underneath - the thumbnails
 * have a fixed size and never go through that measurement, which is why they kept
 * looking fine while the main image did not.
 *
 * There is no measurement here. The frame is a fixed height from one variable, the
 * image fills it, and nothing can collapse: every element in the chain - frame,
 * stage, slide, image - states its height explicitly.
 */

const FALLBACK = '/placeholder.svg';

/** The initials block used when a photo is missing or fails to load. */
const PhotoFallback = ({ label }) => (
  <div
    style={{
      width: '100%',
      height: '100%',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'var(--bg-subtle)',
      color: 'var(--brand)',
      fontWeight: 800,
      fontSize: 22,
      letterSpacing: '.06em',
      opacity: 0.55,
    }}
  >
    {String(label || 'OK')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'OK'}
  </div>
);

const ProductGallery = ({ images = [], title = 'Product', height = '420px' }) => {
  /* Drop anything unusable up front, so the index maths never has to think about
     a blank entry again. */
  const photos = useMemo(() => {
    const clean = (Array.isArray(images) ? images : [])
      .map((i) => (typeof i === 'string' ? i.trim() : i?.url || ''))
      .filter(Boolean);
    return clean.length ? clean : [FALLBACK];
  }, [images]);

  const [index, setIndex] = useState(0);
  const [broken, setBroken] = useState({});
  /* Which way the last move went, so the animation can slide in from the side you
     are travelling towards instead of always from the same place. */
  const [dir, setDir] = useState(0);
  const touch = useRef({ x: 0, y: 0, active: false });

  /* A colour change can shorten the list under a larger index; without this the
     gallery would point past the end and render nothing. */
  useEffect(() => {
    if (index > photos.length - 1) setIndex(0);
  }, [photos.length, index]);

  const safeIndex = Math.min(index, photos.length - 1);
  const current = photos[safeIndex];
  const many = photos.length > 1;

  const go = (step) => {
    setDir(step);
    setIndex((i) => (i + step + photos.length) % photos.length);
  };

  /*
   * Swipe, for the device most people actually use.
   *
   * The gesture is read only when it is more horizontal than vertical and has
   * travelled far enough, so scrolling the page past the gallery never flips the
   * photo by accident.
   */
  const onTouchStart = (e) => {
    const t = e.touches[0];
    touch.current = { x: t.clientX, y: t.clientY, active: true };
  };
  const onTouchEnd = (e) => {
    if (!touch.current.active || !many) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touch.current.x;
    const dy = t.clientY - touch.current.y;
    touch.current.active = false;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy)) return;
    go(dx < 0 ? 1 : -1);
  };

  return (
    <div className="pg">
      <div className="pg-stage" style={{ height }} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        {broken[current] ? (
          <PhotoFallback label={title} />
        ) : (
          <img
            key={`${current}-${dir}`}
            src={current}
            alt={`${title} - photo ${safeIndex + 1}`}
            className={`pg-image pg-in-${dir < 0 ? 'left' : 'right'}`}
            /* eager: this is the first thing on the page and the whole reason the
               visitor opened it. Nothing about it should be deferred. */
            loading="eager"
            decoding="async"
            onError={() => setBroken((b) => ({ ...b, [current]: true }))}
          />
        )}

        {many && (
          <>
            <button type="button" className="pg-arrow pg-arrow-left" onClick={() => go(-1)} aria-label="Previous photo">
              <FiChevronLeft size={20} />
            </button>
            <button type="button" className="pg-arrow pg-arrow-right" onClick={() => go(1)} aria-label="Next photo">
              <FiChevronRight size={20} />
            </button>
            <span className="pg-count">
              {safeIndex + 1} / {photos.length}
            </span>
          </>
        )}
      </div>

      {many && (
        <div className="pg-thumbs" role="tablist" aria-label="Product photos">
          {photos.map((src, i) => (
            <button
              key={`${src}-${i}`}
              type="button"
              role="tab"
              aria-selected={i === safeIndex}
              aria-label={`Photo ${i + 1} of ${photos.length}`}
              className={`pg-thumb${i === safeIndex ? ' is-active' : ''}`}
              onClick={() => setIndex(i)}
            >
              {broken[src] ? (
                <PhotoFallback label={`${i + 1}`} />
              ) : (
                <img src={src} alt="" loading="lazy" onError={() => setBroken((b) => ({ ...b, [src]: true }))} />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default ProductGallery;
