import React, { useState, useRef, useEffect } from 'react';
import { Link, useNavigate, NavLink } from 'react-router-dom';
import {
  FiSearch,
  FiShoppingCart,
  FiUser,
  FiHeart,
  FiMenu,
  FiX,
  FiChevronDown,
  FiCamera,
  FiMic,
  FiChevronLeft,
  FiChevronRight,
} from 'react-icons/fi';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import Logo from './Logo';
import { STOREFRONT_NAV } from '../utils/catalogTaxonomy';
import { useSiteFooter } from '../services/homeContent';
import NotificationBell from './NotificationBell.jsx';
import toast from 'react-hot-toast';

/*
 * Destinations each console offers from the avatar menu. Keyed by the same
 * `activeRole` the guards use, so a new role gets its entries in one place
 * instead of another conditional bolted onto the JSX.
 */
const CONSOLE_LINKS = {
  seller: [
    { label: 'Seller Dashboard', path: '/seller/dashboard' },
    { label: 'My Products', path: '/seller/products' },
    { label: 'My Orders', path: '/seller/orders' },
    { label: 'My Listings', path: '/seller/stock' },
  ],
  admin: [
    { label: 'Admin Panel', path: '/admin' },
    { label: 'Orders', path: '/admin/orders' },
    { label: 'Supply Claims', path: '/admin/supply-claims' },
    { label: 'Cash Reconciliation', path: '/admin/cash-reconciliation' },
  ],
  staff: [{ label: 'Staff Workspace', path: '/staff' }],
  executive: [{ label: 'Executive Desk', path: '/executive/dashboard' }],
  manufacturer: [{ label: 'Manufacturer Portal', path: '/manufacturer/dashboard' }],
  manufacturerSeller: [{ label: 'Manufacturer-Seller Portal', path: '/manufacturer-seller/dashboard' }],
  deliveryPartner: [{ label: 'Partner Dashboard', path: '/delivery-partner/dashboard' }],
};

/* owner doctrine (security batch): a console session ends the moment its operator
   leaves the console — storefront pages never carry a desk token. */
export const CONSOLE_PREFIXES = {
  admin: ['/admin', '/store/admin'],
  seller: ['/seller', '/store'],
  staff: ['/staff'],
  executive: ['/executive'],
  manufacturer: ['/manufacturer/dashboard', '/manufacturer/login', '/manufacturer/onboarding'],
  manufacturerSeller: ['/manufacturer-seller'],
  deliveryPartner: ['/delivery-partner'],
};

const Header = () => {
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [profileDropdown, setProfileDropdown] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const [showLeftIndicator, setShowLeftIndicator] = useState(false);
  const [showRightIndicator, setShowRightIndicator] = useState(true);
  // The arrow buttons only appear when the strip genuinely overflows; on a wide
  // screen where every link fits they would be dead weight.
  const [railOverflow, setRailOverflow] = useState(false);
  const categoryNavRef = useRef(null);
  const {
    user,
    seller,
    admin,
    isAuthenticated,
    isCustomerAuthenticated,
    activeRole,
    roleConsole,
    logout,
    sellerLogout,
    staffLogout,
    adminLogout,
    executiveLogout,
    manufacturerLogout,
    manufacturerSellerLogout,
    partnerLogout,
  } = useAuth();
  const { totalItems } = useCart();
  const navigate = useNavigate();

  // Handle category nav scroll indicators
  useEffect(() => {
    const nav = categoryNavRef.current;
    if (!nav) return;

    const measure = () => {
      const { scrollLeft, scrollWidth, clientWidth } = nav;
      setShowLeftIndicator(scrollLeft > 0);
      setShowRightIndicator(scrollLeft < scrollWidth - clientWidth - 10);
      setRailOverflow(scrollWidth > clientWidth + 10);
    };

    nav.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    // Webfonts settle after first paint and change the strip's width, so measure
    // again shortly after mount instead of trusting the first pass.
    measure();
    const t = setTimeout(measure, 400);

    return () => {
      nav.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
      clearTimeout(t);
    };
  }, []);

  // One press moves roughly a screenful of links, which feels the same on a 13"
  // laptop and a 34" monitor.
  const scrollRail = (direction) => {
    const nav = categoryNavRef.current;
    if (!nav) return;
    nav.scrollBy({ left: direction * Math.max(200, nav.clientWidth * 0.7), behavior: 'smooth' });
  };

  const handleSearch = (e) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/search?q=${encodeURIComponent(searchQuery.trim())}`);
    }
  };

  // One button for whichever console is open. Each role keeps its own logout
  // because they clear different keys and re-point different sockets.
  const signOutRole = () => {
    const byRole = {
      seller: sellerLogout,
      admin: adminLogout,
      staff: staffLogout,
      executive: executiveLogout,
      manufacturer: manufacturerLogout,
      manufacturerSeller: manufacturerSellerLogout,
      deliveryPartner: partnerLogout,
    };
    const fn = byRole[activeRole];
    if (typeof fn === 'function') fn();
    else logout();
    navigate('/');
  };

  const handleLogout = () => {
    if (seller) {
      sellerLogout();
      navigate('/seller/login');
    } else {
      logout();
      navigate('/');
    }
    setProfileDropdown(false);
  };

  // Shared with the browse page so the second-hand nav and the filter column
  // can never list different shops.
  // The administrator can relabel or retire entries in the category strip.
  const siteFooter = useSiteFooter();
  const categories = siteFooter.nav || STOREFRONT_NAV;

  const displayName = user?.name || seller?.storeName || seller?.businessName || 'Account';
  useEffect(() => {
    if (!activeRole || activeRole === 'user') return;
    const prefixes = CONSOLE_PREFIXES[activeRole];
    if (!prefixes) return;
    const here = typeof window !== 'undefined' ? window.location.pathname : '/';
    const inside = prefixes.some(
      (p) =>
        here === p ||
        here.startsWith(`${p}/`) ||
        here.startsWith(`${p}?`) ||
        (p === '/store' && here.startsWith('/store'))
    );
    if (inside) return;
    try {
      const fn = {
        seller: sellerLogout,
        admin: adminLogout,
        staff: staffLogout,
        executive: executiveLogout,
        manufacturer: manufacturerLogout,
        manufacturerSeller: manufacturerSellerLogout,
        deliveryPartner: partnerLogout,
      }[activeRole];
      (typeof fn === 'function' ? fn : logout)();
      toast.info('You left the desk — that session was ended here for safety. Sign in again when you return.', {
        id: 'console-scope',
      });
    } catch {
      /* best effort; the redirect owns the UX */
    }
  }, [activeRole, typeof window !== 'undefined' ? window.location.pathname : '/']);

  return (
    <>
      {/*
       * The floating glass bar (owner reference 1): a rounded, blurred navy
       * pane that the page scrolls under — not a wall-fixed strip. The old
       * SECOND ROW (the category rail) is gone BY DESIGN: those destinations
       * now live where users expect them — the Shop dropdown on desktop
       * (reference 4) and the drawer on mobile (reference 3) — one voice, two
       * surfaces, zero duplicate navigation.
       */}
      <div className="hdr-float">
        <a href="#main-content" className="skip-link">
          Skip to content
        </a>
        <header className="hdr-glass">
          <div className="hdr-inner">
            {/* Mobile hamburger (reference 2) — small screens only */}
            <button
              type="button"
              className="hdr-icon-btn hdr-burger"
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((v) => !v)}
            >
              {mobileMenuOpen ? <FiX size={20} /> : <FiMenu size={20} />}
            </button>

            <Link to="/" className="hdr-logo" aria-label="Apna Optician home">
              <img
                src="/logo.png"
                alt="Apna Optician"
                style={{ height: 30, width: 'auto', maxWidth: '46vw', objectFit: 'contain', display: 'block' }}
              />
            </Link>

            {/* Desktop primary row */}
            <nav className="hdr-links hide-mobile" aria-label="Primary">
              <div className="hdr-shop" onMouseEnter={() => setProfileDropdown(profileDropdown)}>
                <button
                  type="button"
                  className={`hdr-link hdr-shop-btn ${shopOpen ? 'is-open' : ''}`}
                  aria-expanded={shopOpen}
                  onClick={() => setShopOpen((v) => !v)}
                >
                  Shop{' '}
                  <FiChevronDown
                    size={13}
                    style={{ transform: shopOpen ? 'rotate(180deg)' : 'none', transition: 'transform .18s ease' }}
                  />
                </button>
                <AnimatePresence>
                  {shopOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 8, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.985 }}
                      transition={{ duration: 0.18, ease: 'easeOut' }}
                      className="hdr-pop glass"
                      role="menu"
                      onMouseLeave={() => setShopOpen(false)}
                    >
                      <div className="hdr-pop-grid">
                        {STOREFRONT_NAV.map((n) => (
                          <Link key={n.path} to={n.path} role="menuitem" onClick={() => setShopOpen(false)}>
                            <span className="hdr-pop-name">{n.name}</span>
                            <span className="hdr-pop-go">Browse →</span>
                          </Link>
                        ))}
                      </div>
                      <div className="hdr-pop-foot">
                        <Link to="/categories" onClick={() => setShopOpen(false)}>
                          All categories
                        </Link>
                        <Link to="/offers" onClick={() => setShopOpen(false)}>
                          Live offers
                        </Link>
                        <Link to="/face-shape-guide" onClick={() => setShopOpen(false)}>
                          Face &amp; fit guide
                        </Link>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
              <NavLink to="/offers" className="hdr-link" onClick={() => setShopOpen(false)}>
                Offers
              </NavLink>
              <NavLink to="/prescription" className="hdr-link" onClick={() => setShopOpen(false)}>
                Prescription
              </NavLink>
              <NavLink to="/help" className="hdr-link" onClick={() => setShopOpen(false)}>
                Help
              </NavLink>
            </nav>

            {/* Search rides the middle (voice + face-guide affordances kept) */}
            <form onSubmit={handleSearch} className="hdr-search hide-on-small-mobile" role="search">
              <FiSearch size={16} />
              <input
                type="text"
                placeholder="Search eyewear, brands, prescriptions…"
                aria-label="Search for sunglasses, eyeglasses, contact lenses and more"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <button
                type="button"
                title="Search by face photo"
                aria-label="Face shape guide"
                onClick={() => navigate('/face-shape-guide')}
              >
                <FiCamera size={16} />
              </button>
              <button
                type="button"
                title="Voice search"
                aria-label="Voice search"
                onClick={() => {
                  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
                  if (SR) {
                    const rec = new SR();
                    rec.lang = 'en-US';
                    rec.onresult = (ev) => {
                      const t = ev.results[0][0].transcript;
                      setSearchQuery(t);
                      navigate(`/search?q=${encodeURIComponent(t)}`);
                    };
                    rec.start();
                  } else {
                    alert('Voice search is not supported in your browser');
                  }
                }}
              >
                <FiMic size={16} />
              </button>
            </form>

            <div className="hdr-actions">
              {/* Phone-sized screens get an icon, not a squeezed text field:
                  the tap hands the shopper to /search, which owns the input,
                  the suggestions and the filters. */}
              <Link
                to="/search"
                className="hdr-icon-btn show-on-small-mobile"
                aria-label="Search products"
                title="Search"
              >
                <FiSearch size={19} />
              </Link>
              <Link to="/wishlist" className="hdr-icon-btn" aria-label="Wishlist">
                <FiHeart size={19} />
              </Link>
              <Link to="/cart" className="hdr-icon-btn" aria-label={`Cart, ${totalItems} items`}>
                <FiShoppingCart size={19} />
                {totalItems > 0 && <span className="hdr-badge">{totalItems > 99 ? '99+' : totalItems}</span>}
              </Link>
              {isCustomerAuthenticated ? <NotificationBell /> : null}

              {/* Console / account — the same role map, tidied into one card */}

              <div className="hdr-acc">
                <button
                  type="button"
                  className={`hdr-icon-btn ${profileDropdown ? 'is-on' : ''}`}
                  aria-label="Account"
                  aria-expanded={profileDropdown}
                  onClick={() => setProfileDropdown((v) => !v)}
                >
                  <FiUser size={19} />
                </button>
                <AnimatePresence>
                  {profileDropdown && (
                    <motion.div
                      initial={{ opacity: 0, y: 8, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.985 }}
                      transition={{ duration: 0.16, ease: 'easeOut' }}
                      className="hdr-pop glass hdr-pop-account"
                      onMouseLeave={() => setProfileDropdown(false)}
                    >
                      {isAuthenticated ? (
                        <>
                          <div className="hdr-pop-hello">
                            <strong>{displayName}</strong>
                            <span>
                              {activeRole ? String(activeRole).replace('manufacturerSeller', 'retailer') : 'customer'}
                            </span>
                          </div>
                          <Link to="/profile" onClick={() => setProfileDropdown(false)}>
                            Your account
                          </Link>
                          <Link to="/orders" onClick={() => setProfileDropdown(false)}>
                            Orders &amp; tracking
                          </Link>
                          <Link to="/wishlist" onClick={() => setProfileDropdown(false)}>
                            Wishlist
                          </Link>
                          <Link to="/prescriptions" onClick={() => setProfileDropdown(false)}>
                            Prescriptions
                          </Link>
                          <button type="button" className="hdr-pop-signout" onClick={signOutRole}>
                            Sign out
                          </button>
                        </>
                      ) : (
                        <>
                          <div className="hdr-pop-hello">
                            <strong>Sign in</strong>
                            <span>orders, wishlist, one-time passwords</span>
                          </div>
                          <Link to="/login" onClick={() => setProfileDropdown(false)}>
                            Login / Sign up
                          </Link>
                          <Link to="/seller/register" onClick={() => setProfileDropdown(false)}>
                            Sell on Apna Optician
                          </Link>
                        </>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </header>
        <span id="main-content" tabIndex={-1} />
      </div>

      {/* Backdrop + drawer (references 2 & 3): the whole navigation, mobile-first */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <>
            <motion.div
              key="bd"
              className="hdr-scrim"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.aside
              key="drawer"
              className="hdr-drawer glass"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'tween', duration: 0.22, ease: 'easeOut' }}
              aria-label="Menu"
            >
              <div className="hdr-drawer-top">
                <img src="/logo.png" alt="Apna Optician" style={{ height: 26 }} />
                <button
                  type="button"
                  className="hdr-icon-btn"
                  aria-label="Close menu"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  <FiX size={20} />
                </button>
              </div>
              <Link to="/search" className="hdr-drawer-search" onClick={() => setMobileMenuOpen(false)}>
                <FiSearch size={16} />
                <span>Search eyewear, brands, lenses…</span>
              </Link>
              <div className="hdr-drawer-scope">Shop</div>
              <div className="hdr-drawer-grid">
                {STOREFRONT_NAV.map((n) => (
                  <Link key={n.path} to={n.path} onClick={() => setMobileMenuOpen(false)}>
                    {n.name}
                  </Link>
                ))}
              </div>
              <div className="hdr-drawer-scope">More</div>
              {[
                ['/offers', 'Live offers'],
                ['/prescription', 'Prescription service'],
                ['/face-shape-guide', 'Face & fit guide'],
                ['/coupons', 'Coupon centre'],
                ['/help', 'Help centre'],
                ['/categories', 'All categories'],
              ].map(([p, label]) => (
                <Link key={p} to={p} className="hdr-drawer-row" onClick={() => setMobileMenuOpen(false)}>
                  {label}
                </Link>
              ))}
              <div className="hdr-drawer-scope">Account</div>
              {isAuthenticated ? (
                <>
                  <Link to="/profile" className="hdr-drawer-row" onClick={() => setMobileMenuOpen(false)}>
                    Your account
                  </Link>
                  <Link to="/orders" className="hdr-drawer-row" onClick={() => setMobileMenuOpen(false)}>
                    Orders &amp; tracking
                  </Link>
                  <button
                    type="button"
                    className="hdr-drawer-row hdr-drawer-signout"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      signOutRole();
                    }}
                  >
                    Sign out
                  </button>
                </>
              ) : (
                <Link to="/login" className="hdr-drawer-cta" onClick={() => setMobileMenuOpen(false)}>
                  Login / Sign up
                </Link>
              )}
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
};

export default Header;
