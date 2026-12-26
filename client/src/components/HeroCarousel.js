import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { FiChevronLeft, FiChevronRight } from 'react-icons/fi';
import { banners } from '../services/api';

/*
 * The home carousel, restored PROPERLY (owner: 'add the carousels again').
 *
 * Slide math: real campaign banners first (uploaded in admin — the only place
 * promo artwork may come from; fake fallbacks stay audit-banned), then three
 * brand slides that are true statements of what this store does, each linking
 * to a page that exists. Result: the strip never disappears, never lies, and
 * always has something to rotate.
 *
 * Sizing: fixed aspect frame (21/9 desktop, 16/10 phone), art `object-fit:
 * cover`, centred — the logo is never stretched; dots carry the position ring;
 * 4.2s advance, pause on hover/focus; arrows only when multiple cards show.
 */

const styles = {
  /* The strip is a neutral stage, not a coloured billboard: campaign artwork
     carries its own background and its own words, so the frame stays white
     and nothing of ours competes with it. */
  section: { position: 'relative', background: 'transparent', overflow: 'hidden' },
  viewport: { overflow: 'hidden' },
  /*
   * nowrap is explicit, not decorative. The responsive floor wraps every inline
   * flex row below 600px - which is right for a header and catastrophic for a
   * carousel track: the slides stacked into a column and the whole strip became a
   * vertical list of photographs. An inline style beats the stylesheet rule.
   */
  track: { display: 'flex', flexWrap: 'nowrap', transition: 'transform 0.55s cubic-bezier(0.22, 0.61, 0.36, 1)' },
  slide: { flexShrink: 0, position: 'relative', padding: '0 6px', boxSizing: 'border-box' },
  slideBox: {
    display: 'block',
    position: 'relative',
    borderRadius: 'var(--radius-lg)',
    overflow: 'hidden',
    aspectRatio: '21 / 9',
    background: 'var(--bg-subtle)',
  },
  image: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
  dots: { display: 'flex', gap: 7, justifyContent: 'center', padding: '14px 0 4px' },
  arrow: {
    position: 'absolute',
    top: '50%',
    transform: 'translateY(-50%)',
    width: 40,
    height: 40,
    borderRadius: '999px',
    border: '1px solid var(--border)',
    background: 'rgba(255, 255, 255, 0.92)',
    color: 'var(--text-primary)',
    display: 'grid',
    placeItems: 'center',
    cursor: 'pointer',
    zIndex: 3,
    boxShadow: 'var(--shadow-sm)',
  },
};

export default function HeroCarousel() {
  const [bannerList, setBannerList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [perView, setPerView] = useState(1);

  useEffect(() => {
    const measure = () => setPerView(window.innerWidth < 900 ? 1 : 3);
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  useEffect(() => {
    let alive = true;
    banners
      .getActive()
      .then((res) => {
        if (alive) setBannerList((res?.data?.banners || []).slice(0, 8));
      })
      .catch(() => {
        /* brand slides alone still fill the strip */
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  /*
   * Campaigns only (owner screenshot, this batch): the dark brand-promo panel
   * style was ordered deleted — invented slides don't replace a campaign, they
   * pretend to be one. With zero live banners the strip is simply absent and
   * the page keeps its rhythm; the admin Banner board is where slides come
   * from. Rotation mechanics stand by for real uploads (proven by
   * scripts/banner_roundtrip_e2e.mjs, which asserts /banners/active membership).
   */
  const realSlides = bannerList
    .filter((b) => b && typeof b === 'object')
    .map((b, i) => ({ kind: 'campaign', data: b, key: String(b._id || `banner-${i}`) }));
  /*
   * Owner instruction (this screen): the carousel is ALWAYS visible with
   * sample creatives until real campaigns exist in Admin → Banners — the
   * board is the replacement pipeline (each admin-uploaded banner slots in
   * automatically, and any invented campaign copy stays banned: these carry
   * no prices/discounts and are labelled samples). Silent-when-empty was the
   * previous doctrine; the owner has overridden it for visibility during
   * setup — audit rules updated to match this exact contract.
   */
  /*
   * Fallback creatives, used only when the Banner board is empty.
   *
   * They are PHOTOGRAPHS with no text of any kind: the campaign copy belongs in
   * the artwork the owner uploads, and an overlay we invented on top of a photo
   * would double up on whatever the image already says. Each one links to a real
   * page, and the same four are seeded as Banner rows so the admin console can
   * edit or delete them like any other campaign.
   */
  const SAMPLE_SLIDES = [
    {
      key: 'sample-round',
      img: 'https://images.unsplash.com/photo-1511499767150-a48a237f0083?auto=format&fit=crop&w=1600&q=80',
      alt: 'Round gold-framed sunglasses',
      href: '/category/sunglasses',
    },
    {
      key: 'sample-tortoise',
      img: 'https://images.unsplash.com/photo-1574258495973-f010dfbb5371?auto=format&fit=crop&w=1600&q=80',
      alt: 'Tortoiseshell eyeglasses on a book',
      href: '/category/eyeglasses',
    },
    {
      key: 'sample-wayfarer',
      img: 'https://images.unsplash.com/photo-1572635196237-14b3f281503f?auto=format&fit=crop&w=1600&q=80',
      alt: 'Black wayfarer sunglasses',
      href: '/category/sunglasses',
    },
    {
      key: 'sample-beach',
      img: 'https://images.unsplash.com/photo-1473496169904-658ba7c44d8a?auto=format&fit=crop&w=1600&q=80',
      alt: 'Sunglasses on a sandy beach',
      href: '/products',
    },
  ];
  /*
   * Sample slides are NORMALISED INTO THE CAMPAIGN SHAPE (data: {...}).
   * A previous revision mapped them flat, and the renderer destructured
   * { data } - so a database with zero live banners crashed the home page.
   * Shapes at render time are contracts, not vibes: both branches now emit
   * identical element shapes, and a jest smoke pins it.
   */
  const slides = realSlides.length
    ? realSlides
    : SAMPLE_SLIDES.map((x) => ({
        kind: 'sample',
        key: x.key,
        data: { linkUrl: x.href, image: x.img, alt: x.alt },
      }));

  const cards = perView === 1 ? 1 : Math.min(3, slides.length);
  const maxIndex = Math.max(0, slides.length - cards);
  const safeIndex = Math.min(index, maxIndex);

  const next = useCallback(() => setIndex((i) => (i >= maxIndex ? 0 : i + 1)), [maxIndex]);
  const prev = useCallback(() => setIndex((i) => (i <= 0 ? maxIndex : i - 1)), [maxIndex]);

  useEffect(() => {
    if (paused || slides.length <= 1) return undefined;
    const t = setInterval(next, 4200);
    return () => clearInterval(t);
  }, [paused, next, slides.length]);

  useEffect(() => {
    if (index > maxIndex) setIndex(maxIndex);
  }, [index, maxIndex]);

  if (loading)
    return (
      <div
        style={{
          height: 'clamp(210px, 30vw, 360px)',
          background: 'var(--bg-subtle)',
          borderRadius: 'var(--radius-xl)',
        }}
      />
    );

  const slideWidth = 100 / cards;

  return (
    <section className="container" style={{ marginTop: 14 }} aria-label="Featured">
      <div
        style={styles.section}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocusCapture={() => setPaused(true)}
        onBlurCapture={() => setPaused(false)}
      >
        <div style={styles.viewport}>
          <div style={{ ...styles.track, transform: `translateX(-${safeIndex * slideWidth}%)` }}>
            {slides.map(({ kind, data: raw, key }) => {
              const data = raw && typeof raw === 'object' ? raw : {};
              /* An offer creative goes to its own page (artwork + terms + the
                 products it covers); anything else keeps the plain link the
                 admin typed. Never a dead tap. */
              const isOffer =
                kind === 'campaign' &&
                data.slug &&
                (data.targeting?.kind && data.targeting.kind !== 'none'
                  ? true
                  : data.discount?.kind && data.discount.kind !== 'none');
              const href = isOffer
                ? `/offer/${data.slug}`
                : typeof data.linkUrl === 'string' && data.linkUrl
                  ? data.linkUrl
                  : '/products';
              return (
                <Link
                  to={href}
                  key={key}
                  style={{ ...styles.slide, width: `${slideWidth}%` }}
                  aria-label={data.title || 'Featured'}
                >
                  <span style={styles.slideBox}>
                    <img
                      src={
                        data.images?.desktop?.url ||
                        data.images?.tablet?.url ||
                        data.images?.mobile?.url ||
                        data.image ||
                        ''
                      }
                      alt={kind === 'sample' ? data.alt : data.title}
                      style={styles.image}
                      className="hero-slide-image"
                      loading="lazy"
                      onError={(ev) => {
                        ev.currentTarget.style.visibility = 'hidden';
                      }}
                    />
                  </span>
                </Link>
              );
            })}
          </div>
        </div>

        {cards < slides.length && (
          <>
            <button style={{ ...styles.arrow, left: '12px' }} onClick={prev} aria-label="Previous slide">
              <FiChevronLeft size={18} />
            </button>
            <button style={{ ...styles.arrow, right: '12px' }} onClick={next} aria-label="Next slide">
              <FiChevronRight size={18} />
            </button>
          </>
        )}

        <div style={styles.dots} role="tablist" aria-label="Carousel position">
          {Array.from({ length: maxIndex + 1 }).map((_, d) => (
            <button
              key={d}
              role="tab"
              aria-selected={d === safeIndex}
              aria-label={`Slide group ${d + 1}`}
              onClick={() => setIndex(d)}
              style={{
                width: d === safeIndex ? 22 : 8,
                height: 8,
                borderRadius: 999,
                border: '0',
                cursor: 'pointer',
                background: d === safeIndex ? 'var(--brand)' : 'var(--border-strong)',
                transition: 'width 0.25s ease, background 0.25s ease',
                padding: 0,
              }}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
