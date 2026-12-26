import React from 'react';
import { Link } from 'react-router-dom';
import {
  FiInstagram,
  FiTwitter,
  FiFacebook,
  FiLinkedin,
  FiYoutube,
  FiMail,
  FiPhone,
  FiMapPin,
  FiArrowRight,
} from 'react-icons/fi';
import { useSiteFooter } from '../services/homeContent';

/*
 * Footer, reference-6 pass: a deep-petrol sheet that CLOSES the page like the
 * header opens it. Four honest columns (everything here is a real route that
 * exists — the old version leaked promises no page kept), brand identity from
 * the admin-editable site settings (single source: services/homeContent), and
 * a trust line that states policies instead of decorating them.
 */
const COLUMNS = [
  {
    title: 'Shop',
    links: [
      ['/products', 'All eyewear'],
      ['/category/eyeglasses', 'Eyeglasses'],
      ['/category/sunglasses', 'Sunglasses'],
      ['/category/contact-lenses', 'Contact lenses'],
      ['/offers', 'Live offers'],
      ['/categories', 'Collections'],
    ],
  },
  {
    title: 'Your order',
    links: [
      ['/orders', 'Order history'],
      ['/cart', 'Cart'],
      ['/wishlist', 'Wishlist'],
    ],
  },
  {
    title: 'Eye care',
    links: [
      ['/prescription', 'Prescription service'],
      ['/brands', 'Brands'],
      ['/face-shape-guide', 'Face & fit guide'],
      ['/products', 'Shop everything'],
      ['/help', 'Help centre'],
    ],
  },
  {
    title: 'Company',
    links: [
      ['/about', 'About us'],
      ['/frame-size-guide', 'Frame size guide'],
      ['/book-appointment', 'Book an eye test'],
      ['/seller/register', 'Sell with us'],
      ['/careers', 'Careers'],
      ['/press', 'Press'],
      ['/contact', 'Contact'],
    ],
  },
];

const LEGAL = [
  ['/policy/terms', 'Terms'],
  ['/policy/privacy', 'Privacy'],
  ['/policy/return', 'Shipping & returns'],
  ['/policy/epr', 'EPR compliance'],
  ['/help/report', 'Report infringement'],
];

// social targets come from the admin-editable site settings; a network with no
// configured URL simply does not render rather than linking to a dead route
const SOCIAL_ORDER = [
  ['instagram', FiInstagram, 'Instagram'],
  ['twitter', FiTwitter, 'X'],
  ['facebook', FiFacebook, 'Facebook'],
  ['youtube', FiYoutube, 'YouTube'],
  ['linkedin', FiLinkedin, 'LinkedIn'],
];

export default function Footer() {
  const cfg = useSiteFooter();
  const contact = cfg.contact || {};

  return (
    <footer className="ft-deep" role="contentinfo">
      {/* sell strip — the one call-to-action the footer earns */}
      <div className="container ft-sell">
        <div>
          <strong>Stock our shelves with your eyewear.</strong>
          <span>Verified shops reach buyers whose prescription matches their frames.</span>
        </div>
        <Link to="/seller/register" className="ft-sell-btn">
          Become a seller <FiArrowRight size={15} />
        </Link>
      </div>

      <div className="container ft-main">
        <div className="ft-brand">
          <img src="/favicon-192.png" alt="" aria-hidden="true" style={{ height: 46, width: 'auto' }} />
          <span className="ft-wordmark">Apna Optician</span>
          <p>
            {cfg.tagline ||
              'Prescription eyewear from verified brands and shops — ground, checked and tracked to your exact numbers.'}
          </p>
          <div className="ft-contact">
            {contact.phone && (
              <a href={`tel:${String(contact.phone).replace(/\s/g, '')}`}>
                <FiPhone size={14} /> {contact.phone}
              </a>
            )}
            {contact.email && (
              <a href={`mailto:${contact.email}`}>
                <FiMail size={14} /> {contact.email}
              </a>
            )}
            {(contact.address || contact.addressLine) && (
              <span>
                <FiMapPin size={14} /> {contact.address || contact.addressLine}
              </span>
            )}
          </div>
          {cfg.social && Object.values(cfg.social).some((u) => /^https?:\/\//.test(String(u))) && (
            <div className="ft-socials" aria-label="Social media">
              {SOCIAL_ORDER.filter(([, , ,]) => false).length === 0 &&
                SOCIAL_ORDER.map(([key, Icon, label]) => {
                  const href = String((cfg.social && cfg.social[key]) || '');
                  if (!/^https?:\/\//.test(href)) return null;
                  return (
                    <a key={label} href={href} aria-label={label} target="_blank" rel="noopener noreferrer">
                      <Icon size={16} />
                    </a>
                  );
                })}
            </div>
          )}
        </div>

        <nav className="ft-cols" aria-label="Footer navigation">
          {COLUMNS.map((c) => (
            <div key={c.title}>
              <h3>{c.title}</h3>
              {c.links.map(([p, label]) => (
                <Link key={`${c.title}:${p}`} to={p}>
                  {label}
                </Link>
              ))}
            </div>
          ))}
          <div>
            <h3>Legal</h3>
            {LEGAL.map(([p, label]) => (
              <Link key={`legal:${p}`} to={p}>
                {label}
              </Link>
            ))}
          </div>
        </nav>
      </div>

      <div className="container ft-bottom">
        <span>
          © {new Date().getFullYear()} Apna Optician. Grievance officer &amp; grievance redressal: see Contact &amp;
          Legal pages.
        </span>
        <span className="ft-trust">7-day returns · COD · shipped with GST invoice · DPDP-compliant</span>
      </div>
    </footer>
  );
}
