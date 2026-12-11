import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  FiHelpCircle,
  FiChevronRight,
  FiSearch,
  FiPackage,
  FiRefreshCw,
  FiCreditCard,
  FiUser,
  FiEye,
  FiShoppingBag,
} from 'react-icons/fi';
import { help } from '../services/api';
import Header from '../components/Header';
import Footer from '../components/Footer';
import { listOf } from '../services/apiResponse.js';

const HELP_CATEGORIES = [
  {
    id: 'orders',
    title: 'Orders & Shipping',
    desc: 'Track orders, delivery status, shipping info',
    icon: <FiPackage size={24} />,
  },
  {
    id: 'returns',
    title: 'Returns & Refunds',
    desc: 'Return policy, refund status, exchanges',
    icon: <FiRefreshCw size={24} />,
  },
  {
    id: 'payments',
    title: 'Payments',
    desc: 'Payment methods, failed payments, invoices',
    icon: <FiCreditCard size={24} />,
  },
  { id: 'account', title: 'Account & Profile', desc: 'Login, password, profile settings', icon: <FiUser size={24} /> },
  {
    id: 'prescription',
    title: 'Prescription & Lenses',
    desc: 'Upload prescription, lens types, power details',
    icon: <FiEye size={24} />,
  },
  { id: 'products', title: 'Products', desc: 'Product info, sizing, brand guides', icon: <FiShoppingBag size={24} /> },
];

const HelpCenter = () => {
  const [searchQuery, setSearchQuery] = useState('');
  const [articles, setArticles] = useState([]);

  useEffect(() => {
    const fetchArticles = async () => {
      try {
        const res = await help.getAll();
        setArticles(listOf(res.data));
      } catch (err) {
        console.error(err);
      }
    };
    fetchArticles();
  }, []);

  const filteredArticles = searchQuery
    ? articles.filter((a) => a.title.toLowerCase().includes(searchQuery.toLowerCase()))
    : [];

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Header />
      <main style={{ flex: 1 }}>
        {/* Hero band: was a full-bleed, square, edge-to-edge blue block with
            no breathing room above it. Now a rounded card inside the page
            gutter, matching the band style the About/Careers/Press pages use. */}
        <div className="container" style={{ paddingTop: 'clamp(20px, 3vw, 32px)' }}>
          <div
            style={{
              background: 'var(--brand)',
              borderRadius: 'var(--radius-lg)',
              padding: 'clamp(28px, 4vw, 48px) clamp(20px, 3.4vw, 40px)',
              textAlign: 'center',
            }}
          >
            <span className="eyebrow">Help centre</span>
            <h1 style={{ fontSize: '28px', fontWeight: 700, color: 'var(--text-white)', marginBottom: '8px' }}>
              How can we help you?
            </h1>
            <p style={{ fontSize: '14px', color: 'rgba(255,255,255,0.8)', marginBottom: '24px' }}>
              Find answers to common questions
            </p>
            <div style={{ maxWidth: '500px', margin: '0 auto', position: 'relative' }}>
              <FiSearch
                style={{
                  position: 'absolute',
                  left: '14px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-light)',
                  fontSize: '18px',
                }}
              />
              <input
                type="text"
                placeholder="Search for help articles..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  width: '100%',
                  padding: '14px 16px 14px 44px',
                  borderRadius: 'var(--radius-md)',
                  border: 'none',
                  fontSize: '15px',
                }}
              />
            </div>
          </div>
        </div>

        {/* paddingTop was 0 here, so the first row of cards began immediately
            under the banner with no gap at all. The band and the content are two
            separate objects and need air between them. */}
        <div className="container page-wrapper" style={{ paddingTop: 'clamp(24px, 3.4vw, 40px)' }}>
          {searchQuery && filteredArticles.length > 0 && (
            <div style={{ marginBottom: '32px' }}>
              <h2 style={{ fontSize: '18px', fontWeight: 600, marginBottom: '16px' }}>Search Results</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {filteredArticles.map((article) => (
                  <Link
                    key={article._id}
                    to={`/help/${article.category}`}
                    className="card"
                    style={{
                      padding: 'var(--card-pad)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <div>
                      <h4 style={{ fontSize: '15px', fontWeight: 500 }}>{article.title}</h4>
                      <p style={{ fontSize: '13px', color: 'var(--text-light)', marginTop: '4px' }}>
                        {article.excerpt}
                      </p>
                    </div>
                    <FiChevronRight style={{ color: 'var(--text-light)' }} />
                  </Link>
                ))}
              </div>
            </div>
          )}

          <h2 style={{ fontSize: '18px', fontWeight: 600, marginBottom: '16px' }}>Browse by Category</h2>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
              gap: '16px',
              marginBottom: '32px',
            }}
          >
            {HELP_CATEGORIES.map((cat) => (
              <Link
                key={cat.id}
                to={`/help/${cat.id}`}
                className="card"
                style={{
                  padding: 'var(--card-pad)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '16px',
                  transition: 'box-shadow 0.2s',
                }}
              >
                <span style={{ fontSize: '32px' }}>{cat.icon}</span>
                <div>
                  <h3 style={{ fontSize: '16px', fontWeight: 600, marginBottom: '4px' }}>{cat.title}</h3>
                  <p style={{ fontSize: '13px', color: 'var(--text-light)' }}>{cat.desc}</p>
                </div>
              </Link>
            ))}
          </div>

          <div
            className="card"
            style={{ padding: 'var(--content-pad)', textAlign: 'center', background: 'var(--primary-light)' }}
          >
            <FiHelpCircle size={32} style={{ color: 'var(--primary)', marginBottom: '12px' }} />
            <h3 style={{ fontSize: '18px', fontWeight: 600, marginBottom: '8px' }}>Still need help?</h3>
            <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginBottom: '16px' }}>
              Our support team is here for you
            </p>
            <Link to="/help/contact" className="btn btn-primary">
              Contact Us
            </Link>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default HelpCenter;
