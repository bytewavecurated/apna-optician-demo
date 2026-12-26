import React, { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { FiLogOut, FiHome, FiChevronRight } from 'react-icons/fi';
import { useAuth } from '../contexts/AuthContext';
import { MSeller_NAV } from '../utils/portalNav';

/*
 * PortalFrame — the one console shell the owner's references 7 & 8 describe:
 * a deep-petrol glass rail (sections, icons, active pill), a light floating
 * content stage, a slim top strip with role + back-to-storefront.
 *
 * Design discipline, not décor:
 *  - the rail is collapsed to an icon strip on <1024px and to a slide-over at
 *    phone width (reference 8's density survives small screens);
 *  - every item is a REAL route of that console (no parked, unreachable rows);
 *  - one component instance per console = one place to fix navigation forever.
 */
const ROLE_META = {
  seller: { title: 'Shop desk', logout: 'sellerLogout', home: '/seller' },
  manufacturer: { title: 'Manufacturing', logout: 'manufacturerLogout', home: '/manufacturer' },
  manufacturerSeller: { title: 'Retail desk', logout: 'manufacturerSellerLogout', home: '/manufacturer-seller' },
  executive: { title: 'Field desk', logout: 'executiveLogout', home: '/executive' },
  deliveryPartner: { title: 'Partner desk', logout: 'partnerLogout', home: '/delivery-partner' },
  staff: { title: 'Staff desk', logout: 'staffLogout', home: '/staff' },
};

export default function PortalFrame({ role = 'seller', items = [], groups = null, title, children, header }) {
  const auth = useAuth();
  const { logout } = auth;
  const navigate = useNavigate();
  const [mobileNav, setMobileNav] = useState(false);

  /*
   * A retailer opens the same pages a seller does - they are the same pages, on
   * purpose - but each page asks for the frame as `role="seller"`. So a retailer
   * clicking Products had the rail change from "Retail desk" to "Shop desk" and
   * offer them the shop's links: the console changed identity under them, which
   * is exactly what "I am taken to the seller panel" looked like.
   *
   * The frame now defers to who is actually signed in when the page only asks for
   * the generic seller frame.
   */
  const viewerRole = auth.activeRole;
  const effectiveRole = role === 'seller' && viewerRole === 'manufacturerSeller' ? 'manufacturerSeller' : role;

  const logoutFn = auth[ROLE_META[effectiveRole]?.logout];
  const meta = ROLE_META[effectiveRole] || ROLE_META.seller;
  const effectiveItems = effectiveRole === 'manufacturerSeller' && role === 'seller' ? MSeller_NAV : items;
  const signOut = () => {
    (typeof logoutFn === 'function' ? logoutFn : logout)();
    navigate('/');
  };
  const sections = groups || [{ label: '', links: effectiveItems }];

  const rail = (
    <aside className="pf-rail glass-deep" aria-label={`${meta.title} navigation`}>
      <div className="pf-rail-top">
        <Link to="/" className="pf-logo-chip" aria-label="Apna Optician home">
          <img
            src="/logo.png"
            alt="Apna Optician"
            style={{ height: 24, width: 'auto', maxWidth: '100%', objectFit: 'contain' }}
          />
        </Link>
        <span className="pf-role-tag">
          {title || meta.title}
          {/*
            The badge is the difference between the two consoles. A retail desk
            runs the same tools as a shop - same catalogue, same orders, same
            money - so without a mark you cannot tell whose console you are
            looking at in a screenshot or a support call.
          */}
          {effectiveRole === 'manufacturerSeller' && <span className="pf-ms-badge">M</span>}
        </span>
      </div>
      <nav className="pf-nav">
        {sections.map((sec) => (
          <div key={sec.label || 'main'} className="pf-section">
            {sec.label && <div className="pf-section-label">{sec.label}</div>}
            {sec.links.map((it) => (
              <NavLink
                key={it.to}
                to={it.to}
                end={it.end}
                onClick={() => setMobileNav(false)}
                className={({ isActive }) => `pf-link ${isActive ? 'is-active' : ''}`}
              >
                {it.icon ? <span className="pf-ico">{it.icon}</span> : <span className="pf-ico pf-dot" />}
                <span>{it.label}</span>
                <FiChevronRight size={13} className="pf-chev" />
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="pf-rail-foot">
        <Link to="/" className="pf-link">
          <span className="pf-ico">
            <FiHome size={15} />
          </span>
          <span>Storefront</span>
        </Link>
        <button type="button" className="pf-link pf-signout" onClick={signOut}>
          <span className="pf-ico">
            <FiLogOut size={15} />
          </span>
          <span>Sign out</span>
        </button>
      </div>
    </aside>
  );

  return (
    <div className="pf-shell">
      <button type="button" className="pf-burger" aria-label="Open desk menu" onClick={() => setMobileNav((v) => !v)}>
        ☰
      </button>
      {mobileNav && <div className="pf-scrim" onClick={() => setMobileNav(false)} />}
      <div className={`pf-rail-wrap ${mobileNav ? 'open' : ''}`}>{rail}</div>
      <main className="pf-stage">
        {header !== null && (
          <header className="pf-top glass">
            <div className="pf-top-title">{title || meta.title}</div>
            <div className="pf-top-right">{header}</div>
          </header>
        )}
        <div className="pf-content">{children}</div>
      </main>
    </div>
  );
}
