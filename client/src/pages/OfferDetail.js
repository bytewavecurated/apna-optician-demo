import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FiArrowLeft, FiPercent, FiShoppingBag } from 'react-icons/fi';
import { banners } from '../services/api';
import Header from '../components/Header';
import Footer from '../components/Footer';
import ProductCard from '../components/ProductCard';
import useSeo from '../utils/seo';

/**
 * The landing page a carousel creative points at.
 *
 * A banner is an offer, not a picture: /offer/:slug shows the artwork, states
 * the discount in words, and lists exactly the products the admin attached to
 * it (a brand, a whole category, or a hand-picked set). The product list is
 * decided by the server from the same visibility gate the browse grid uses, so
 * this page can never advertise something the catalogue hides.
 */

const discountLabel = (discount) => {
  if (!discount || !discount.kind || discount.kind === 'none') return '';
  const value = Number(discount.value) || 0;
  if (discount.kind === 'percentage' && value > 0) return `${value}% off`;
  if (discount.kind === 'flat' && value > 0) return `₹${value.toLocaleString('en-IN')} off`;
  if (discount.kind === 'min-max' && (discount.minPrice || discount.maxPrice)) {
    const lo = Number(discount.minPrice) || 0;
    const hi = Number(discount.maxPrice) || 0;
    if (lo && hi) return `₹${lo.toLocaleString('en-IN')} – ₹${hi.toLocaleString('en-IN')} off`;
    if (hi) return `Up to ₹${hi.toLocaleString('en-IN')} off`;
    return `₹${lo.toLocaleString('en-IN')} off`;
  }
  return '';
};

const OfferDetail = () => {
  const { slug } = useParams();
  const [offer, setOffer] = useState(null);
  const [products, setProducts] = useState([]);
  const [status, setStatus] = useState('loading'); // loading | ready | missing | error

  useEffect(() => {
    let alive = true;
    setStatus('loading');
    banners
      .getOffer(slug)
      .then((res) => {
        if (!alive) return;
        setOffer(res.data?.banner || null);
        setProducts(Array.isArray(res.data?.products) ? res.data.products : []);
        setStatus('ready');
      })
      .catch((err) => {
        if (!alive) return;
        setStatus(err?.response?.status === 404 ? 'missing' : 'error');
      });
    return () => {
      alive = false;
    };
  }, [slug]);

  useSeo({
    title: offer?.title ? `${offer.title} — offer` : 'Offer',
    description: offer?.description || 'A live offer from Apna Optician, with every product it covers.',
  });

  const badge = discountLabel(offer?.discount);
  const hero = offer?.images?.desktop?.url || offer?.images?.tablet?.url || offer?.images?.mobile?.url || '';

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Header />
      <main style={{ flex: 1 }}>
        <div className="container page-wrapper">
          <Link
            to="/offers"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 13,
              color: 'var(--text-secondary)',
              textDecoration: 'none',
              marginBottom: 16,
            }}
          >
            <FiArrowLeft size={14} /> All offers
          </Link>

          {status === 'loading' && (
            <div className="skeleton" style={{ height: 260, borderRadius: 'var(--radius-xl)', marginBottom: 24 }} />
          )}

          {(status === 'missing' || status === 'error') && (
            <div className="card" style={{ padding: '48px 24px', textAlign: 'center' }}>
              <h1 style={{ fontSize: 20, marginBottom: 8 }}>
                {status === 'missing' ? 'This offer is no longer running' : 'We could not load this offer'}
              </h1>
              <p style={{ color: 'var(--text-secondary)', fontSize: 14, marginBottom: 20 }}>
                {status === 'missing'
                  ? 'The campaign may have ended. Browse everything that is live right now.'
                  : 'Something went wrong on the way. Try again in a moment.'}
              </p>
              <Link to="/offers" className="btn btn-primary">
                See live offers
              </Link>
            </div>
          )}

          {status === 'ready' && offer && (
            <>
              <header style={{ marginBottom: 24 }}>
                {hero ? (
                  <div
                    style={{
                      borderRadius: 'var(--radius-xl)',
                      overflow: 'hidden',
                      background: 'var(--bg-subtle)',
                      marginBottom: 20,
                    }}
                  >
                    <img
                      src={hero}
                      alt={offer.title || 'Offer'}
                      style={{ width: '100%', display: 'block', maxHeight: 420, objectFit: 'cover' }}
                    />
                  </div>
                ) : null}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <h1 style={{ fontSize: 'clamp(22px, 3vw, 32px)' }}>{offer.title}</h1>
                  {badge ? (
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        background: 'var(--brand-tint)',
                        color: 'var(--brand-dark)',
                        borderRadius: 999,
                        padding: '6px 12px',
                        fontSize: 13,
                        fontWeight: 600,
                      }}
                    >
                      <FiPercent size={13} /> {badge}
                    </span>
                  ) : null}
                </div>
                {offer.subtitle ? (
                  <p style={{ color: 'var(--text-secondary)', fontSize: 15, marginTop: 6 }}>{offer.subtitle}</p>
                ) : null}
                {offer.description ? (
                  <p style={{ color: 'var(--text-secondary)', fontSize: 14, marginTop: 8, maxWidth: 720 }}>
                    {offer.description}
                  </p>
                ) : null}
              </header>

              <section>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                    marginBottom: 14,
                  }}
                >
                  <h2 style={{ fontSize: 18 }}>In this offer</h2>
                  <span className="mono-sub" style={{ fontSize: 13, color: 'var(--text-light)' }}>
                    {products.length} product{products.length === 1 ? '' : 's'}
                  </span>
                </div>

                {products.length ? (
                  <div className="pgrid">
                    {products.map((p) => (
                      <ProductCard key={p._id} product={p} />
                    ))}
                  </div>
                ) : (
                  <div className="card" style={{ padding: '40px 24px', textAlign: 'center' }}>
                    <FiShoppingBag size={22} style={{ color: 'var(--text-light)' }} />
                    <p style={{ marginTop: 10, color: 'var(--text-secondary)', fontSize: 14 }}>
                      Nothing is attached to this campaign yet. Browse the full catalogue in the meantime.
                    </p>
                    <Link to="/products" className="btn btn-primary" style={{ marginTop: 16 }}>
                      Shop all products
                    </Link>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default OfferDetail;
