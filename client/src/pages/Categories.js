import React from 'react';
import { Link } from 'react-router-dom';
import Header from '../components/Header';
import Footer from '../components/Footer';
import { FiArrowRight } from 'react-icons/fi';
import useSeo from '../utils/seo';

const ALL_CATEGORIES = [
  {
    name: 'Sunglasses',
    image: '/assets/face-1.svg',
    link: '/category/sunglasses',
    color: 'var(--brand)',
    description: 'Protect your eyes in style with our premium sunglasses collection',
    count: '500+ Products',
  },
  {
    name: 'Eyeglasses',
    image: '/assets/face-2.svg',
    link: '/category/eyeglasses',
    color: 'var(--warning)',
    description: 'Find the perfect frames for your prescription needs',
    count: '800+ Products',
  },
  {
    name: 'Contact Lenses',
    image: '/assets/face-3.svg',
    link: '/category/contact-lenses',
    color: 'var(--success)',
    description: 'Comfortable and clear vision with our contact lens range',
    count: '200+ Products',
  },
  {
    name: 'Sports Eyewear',
    image: '/assets/face-4.svg',
    link: '/category/sports',
    color: 'var(--danger)',
    description: 'Performance eyewear designed for athletes and active lifestyles',
    count: '150+ Products',
  },
  {
    name: 'Kids Eyewear',
    image: '/assets/face-5.svg',
    link: '/category/kids',
    color: 'var(--brand)',
    description: 'Durable and fun eyewear designed specifically for children',
    count: '120+ Products',
  },
  {
    name: 'Reading Glasses',
    image: '/assets/face-1.svg',
    link: '/category/reading',
    color: 'var(--success)',
    description: 'Clear close-up vision for reading and detailed work',
    count: '180+ Products',
  },
  {
    name: 'Computer Glasses',
    image: '/assets/face-1.svg',
    link: '/category/computer',
    color: 'var(--brand-dark)',
    description: 'Blue light blocking glasses for digital eye strain relief',
    count: '250+ Products',
  },
  {
    name: 'Safety Eyewear',
    image: '/assets/face-1.svg',
    link: '/category/safety',
    color: 'var(--danger)',
    description: 'Protective eyewear for industrial and workplace safety',
    count: '100+ Products',
  },
];

const styles = {
  container: {
    minHeight: '100vh',
    display: 'flex',
    flexDirection: 'column',
  },
  main: {
    flex: 1,
    padding: 'clamp(28px, 4vw, 44px) 0 clamp(48px, 6vw, 72px)',
  },
  header: {
    textAlign: 'center',
    marginBottom: 'clamp(28px, 4vw, 44px)',
    padding: '0 clamp(20px, 4vw, 44px)',
  },
  title: {
    fontSize: 'clamp(24px, 4vw, 32px)',
    fontWeight: 700,
    color: 'var(--text-primary)',
    marginBottom: '12px',
  },
  subtitle: {
    fontSize: '16px',
    color: 'var(--text-secondary)',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
    gap: 'clamp(18px, 2.4vw, 28px)',
    /* Same gutter as .container: this page rolled its own 1400/24px wrapper,
       so on a wide screen the cards ran right up to the shell frame while every
       other page kept its margin. */
    maxWidth: '1440px',
    margin: '0 auto',
    padding: '0 clamp(20px, 4vw, 44px)',
  },
  card: {
    background: 'var(--bg-white)',
    borderRadius: 'var(--radius-md)',
    overflow: 'hidden',
    boxShadow: 'var(--shadow)',
    transition: 'all 0.3s',
    textDecoration: 'none',
    color: 'inherit',
    display: 'block',
  },
  imageWrap: {
    position: 'relative',
    width: '100%',
    height: '200px',
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    transition: 'transform 0.3s',
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    background: 'rgba(10, 23, 31, 0.58)',
    display: 'flex',
    alignItems: 'flex-end',
    padding: 'clamp(16px, 2.2vw, 24px)',
  },
  count: {
    color: 'var(--text-white)',
    fontSize: '14px',
    fontWeight: 600,
  },
  content: {
    padding: 'var(--card-pad)',
  },
  name: {
    fontSize: '20px',
    fontWeight: 700,
    color: 'var(--text-primary)',
    marginBottom: '8px',
  },
  description: {
    fontSize: '14px',
    color: 'var(--text-secondary)',
    lineHeight: 1.5,
    marginBottom: '16px',
  },
  link: {
    display: 'inline-flex',
    alignItems: 'center',
    color: 'var(--brand)',
    fontSize: '14px',
    fontWeight: 600,
    gap: '4px',
  },
};

export default function Categories() {
  useSeo({
    title: 'Shop by category',
    description:
      'Eyeglasses, sunglasses, contact lenses and eye care - every Apna Optician collection, built the way people actually shop.',
  });
  return (
    <div style={styles.container}>
      <Header />
      <main style={styles.main}>
        <div style={styles.header}>
          <span className="eyebrow">Collections</span>
          <h1 style={styles.title}>Shop by Category</h1>
          <p className="rise rise-1" style={styles.subtitle}>
            Frames, lenses and care — grouped the way people actually shop.
          </p>
        </div>

        <div style={styles.grid}>
          {ALL_CATEGORIES.map((cat) => (
            <Link key={cat.name} to={cat.link} style={styles.card} className="category-grid-card">
              <div style={styles.imageWrap}>
                <img src={cat.image} alt={cat.name} style={styles.image} />
                <div style={styles.overlay}>
                  <span style={styles.count}>{cat.count}</span>
                </div>
              </div>
              <div style={styles.content}>
                <h3 style={styles.name}>{cat.name}</h3>
                <p style={styles.description}>{cat.description}</p>
                <span style={styles.link}>
                  Browse Collection <FiArrowRight size={14} style={{ verticalAlign: 'middle' }} />
                </span>
              </div>
            </Link>
          ))}
        </div>
      </main>
      <Footer />

      <style>{`
        .category-grid-card:hover {
          transform: translateY(-4px);
          box-shadow: 0 4px 16px rgba(0,0,0,0.15);
        }
        .category-grid-card:hover img {
          transform: scale(1.05);
        }
        @media (max-width: 768px) {
          .category-grid-card:nth-child(n+5) {
            display: none;
          }
        }
      `}</style>
    </div>
  );
}
