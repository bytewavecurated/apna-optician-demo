import React, { useState } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  FiChevronLeft,
  FiFileText,
  FiHome,
  FiUsers,
  FiShoppingBag,
  FiPackage,
  FiDollarSign,
  FiTrendingUp,
  FiTruck,
  FiTag,
  FiSettings,
  FiActivity,
  FiImage,
  FiLogOut,
  FiMenu,
  FiX,
  FiShield,
  FiMessageCircle,
  FiHardDrive,
} from 'react-icons/fi';
import { useAuth } from '../../contexts/AuthContext';
import Logo from '../../components/Logo';

const AdminLayout = () => {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const location = useLocation();
  const navigate = useNavigate();
  const { admin, logout } = useAuth();

  const handleLogout = () => {
    logout();
    navigate('/admin/login');
  };

  const menuItems = [
    { label: 'Dashboard', path: '/admin', icon: <FiHome />, exact: true },
    { label: 'Users', path: '/admin/users', icon: <FiUsers /> },
    { label: 'Sellers', path: '/admin/sellers', icon: <FiShoppingBag /> },
    { label: 'Executives', path: '/admin/executives', icon: <FiSettings /> },
    { label: 'Manufacturers', path: '/admin/manufacturers', icon: <FiPackage /> },
    { label: 'Invoices', path: '/admin/invoices', icon: <FiActivity /> },
    { label: 'Orders', path: '/admin/orders', icon: <FiPackage /> },
    { label: 'Revenue', path: '/admin/revenue', icon: <FiDollarSign /> },
    { label: 'Commissions', path: '/admin/commissions', icon: <FiTrendingUp /> },
    { label: 'Sale Events', path: '/admin/sale-events', icon: <FiActivity /> },
    { label: 'Banners', path: '/admin/banners', icon: <FiImage /> },
    { label: 'Prescriptions', path: '/admin/prescriptions', icon: <FiFileText /> },
    { label: 'Coupons', path: '/admin/coupons', icon: <FiTag /> },
    { label: 'Blogs', path: '/admin/blogs', icon: <FiFileText /> },
    { label: 'Chatbot', path: '/admin/chatbot', icon: <FiMessageCircle /> },
    { label: 'Staff', path: '/admin/staff', icon: <FiSettings /> },
    { label: 'Operations', path: '/admin/operations', icon: <FiSettings /> },
    { label: 'Money', path: '/admin/money', icon: <FiSettings /> },
    { label: 'Delivery', path: '/admin/delivery', icon: <FiTruck /> },
    { label: 'Delivery Partners', path: '/admin/delivery-partners', icon: <FiTruck /> },
    { label: 'Supply Claims', path: '/admin/supply-claims', icon: <FiFileText /> },
    { label: 'Cash Reconciliation', path: '/admin/cash-reconciliation', icon: <FiDollarSign /> },
    { label: 'Storage', path: '/admin/storage', icon: <FiHardDrive /> },
    { label: 'Partner Payouts', path: '/admin/partner-payouts', icon: <FiDollarSign /> },
    { label: 'Payout Requests', path: '/admin/payout-queue', icon: <FiDollarSign /> },
    { label: 'GST by Brand', path: '/admin/brand-gst', icon: <FiDollarSign /> },
    { label: 'Verification', path: '/admin/verification', icon: <FiDollarSign /> },
    { label: 'Storefront Content', path: '/admin/site-content', icon: <FiImage /> },
    { label: 'Footer & Nav', path: '/admin/site-footer', icon: <FiImage /> },
    { label: 'Security Desk', path: '/admin/security', icon: <FiShield /> },
    { label: 'Sign-in Audit', path: '/admin/auth-events', icon: <FiShield /> },
    { label: 'Threat Watch', path: '/admin/threats', icon: <FiShield /> },
    { label: 'Minor Governance', path: '/admin/governance', icon: <FiShield /> },
  ];

  // Longest-match wins: '/admin/delivery' used to start-with-light-up BOTH
  // 'Delivery' and 'Delivery Partners' because one path is a prefix string of
  // the other. Picking the item with the longest matching path (and treating
  // the dashboard as an exact-only item) makes exactly one row light.
  const isActive = (item) => {
    const here = location.pathname;
    if (item.exact) return here === item.path;
    if (!here.startsWith(item.path)) return false;
    const best = menuItems
      .filter((m) => !m.exact && here.startsWith(m.path))
      .sort((a, b) => b.path.length - a.path.length)[0];
    return !!best && best.path === item.path;
  };

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: 'var(--bg-page)' }}>
      {/* Sidebar */}
      <aside
        className="admin-rail"
        style={{
          width: sidebarOpen ? '280px' : '80px',
          background: '#244b62',
          borderRight: '1px solid rgba(10, 32, 46, 0.85)',
          transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
          display: 'flex',
          flexDirection: 'column',
          position: 'fixed',
          height: '100vh',
          zIndex: 100,
          overflow: 'hidden',
          boxShadow: 'inset -1px 0 0 rgba(255,255,255,0.06)',
        }}
      >
        {/* Logo Section */}
        <div
          style={{
            padding: sidebarOpen ? '24px' : '24px 16px',
            borderBottom: '1px solid rgba(255,255,255,0.10)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: sidebarOpen ? 'space-between' : 'center',
            minHeight: '80px',
          }}
        >
          {sidebarOpen && <Logo variant="onDark" size={22} tagline={false} />}
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            style={{
              background: 'rgba(255,255,255,0.09)',
              border: 'none',
              cursor: 'pointer',
              padding: '10px',
              borderRadius: 'var(--radius)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#c8dbe6',
              transition: 'background-color 0.2s ease, color 0.2s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'rgba(255,255,255,0.18)';
              e.currentTarget.style.color = '#ffffff';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'rgba(255,255,255,0.09)';
              e.currentTarget.style.color = '#c8dbe6';
            }}
          >
            {sidebarOpen ? <FiX size={20} /> : <FiMenu size={20} />}
          </button>
        </div>

        {/* Navigation */}
        <nav style={{ flex: 1, padding: '16px 12px', overflowY: 'auto', overflowX: 'hidden' }}>
          {menuItems.map((item) => (
            <Link
              key={item.path}
              to={item.path}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '14px',
                padding: sidebarOpen ? '14px 18px' : '14px',
                borderRadius: 'var(--radius)',
                marginBottom: '6px',
                textDecoration: 'none',
                color: isActive(item) ? '#ffffff' : '#a9c3d3',
                background: isActive(item) ? 'rgba(255,255,255,0.13)' : 'transparent',
                fontWeight: isActive(item) ? 600 : 500,
                fontSize: '14px',
                transition: 'background-color 0.15s ease, color 0.15s ease',
                justifyContent: sidebarOpen ? 'flex-start' : 'center',
                position: 'relative',
              }}
              title={!sidebarOpen ? item.label : ''}
              onMouseEnter={(e) => {
                if (isActive(item)) {
                  e.currentTarget.style.background = 'rgba(255,255,255,0.19)';
                  e.currentTarget.style.color = '#ffffff';
                } else {
                  e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
                  e.currentTarget.style.color = '#eaf3f8';
                }
              }}
              onMouseLeave={(e) => {
                if (!isActive(item)) {
                  e.currentTarget.style.background = 'transparent';
                  e.currentTarget.style.color = '#a9c3d3';
                }
              }}
            >
              {isActive(item) && (
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    width: '4px',
                    height: '24px',
                    background: '#fdd209',
                    borderRadius: '0 4px 4px 0',
                  }}
                />
              )}
              <span style={{ fontSize: '20px', flexShrink: 0 }}>{item.icon}</span>
              {sidebarOpen && <span>{item.label}</span>}
            </Link>
          ))}
        </nav>

        {/* User Info & Logout */}
        <div style={{ padding: '16px 12px', borderTop: '1px solid rgba(255,255,255,0.10)' }}>
          {sidebarOpen && admin && (
            <div
              style={{
                padding: '16px',
                marginBottom: '12px',
                background: 'rgba(9, 28, 40, 0.55)',
                borderRadius: 'var(--radius)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
                <div
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: 'var(--radius)',
                    background: 'rgba(255,255,255,0.14)',
                    color: '#bfe3ef',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '16px',
                    fontWeight: 700,
                  }}
                >
                  {(admin.name || 'A')[0].toUpperCase()}
                </div>
                <div style={{ flex: 1 }}>
                  <p style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: '#eef5f9' }}>{admin.name}</p>
                  <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#9fb8c8' }}>{admin.email}</p>
                </div>
              </div>
              <div
                style={{
                  display: 'inline-block',
                  padding: '4px 10px',
                  background: 'var(--brand)',
                  color: 'var(--text-white)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '11px',
                  fontWeight: 600,
                }}
              >
                Administrator
              </div>
            </div>
          )}
          <button
            onClick={handleLogout}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
              padding: sidebarOpen ? '14px 18px' : '14px',
              borderRadius: 'var(--radius)',
              width: '100%',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: '#f4c0bc',
              fontSize: '14px',
              fontWeight: 600,
              justifyContent: sidebarOpen ? 'flex-start' : 'center',
              transition: 'background-color 0.15s ease, color 0.15s ease',
            }}
            title={!sidebarOpen ? 'Logout' : ''}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'var(--danger-light)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent';
            }}
          >
            <FiLogOut size={20} />
            {sidebarOpen && <span>Logout</span>}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div
        style={{
          flex: 1,
          marginLeft: sidebarOpen ? '280px' : '80px',
          transition: 'margin-left 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Top Bar */}
        <header
          className="admin-top"
          style={{
            background: 'var(--bg-white)',
            borderBottom: '1px solid #e8e8e8',
            padding: '20px 32px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            position: 'sticky',
            top: 0,
            zIndex: 50,
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
            <span aria-hidden style={{ width: 1, height: 26, background: 'var(--border)', flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <h1
                style={{
                  fontSize: 18,
                  fontWeight: 800,
                  color: 'var(--text-primary)',
                  margin: 0,
                  letterSpacing: '-0.2px',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {menuItems.find((item) => isActive(item))?.label || 'Admin Panel'}
              </h1>
              <p style={{ fontSize: 11.5, color: 'var(--text-light)', margin: '2px 0 0 0' }}>
                {new Date().toLocaleDateString('en-US', {
                  weekday: 'long',
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })}
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div
              style={{
                padding: '8px 16px',
                background: 'var(--brand-tint)',
                borderRadius: 'var(--radius)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <div
                style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  background: 'var(--success)',
                  boxShadow: '0 0 8px #4caf50',
                }}
              />
              <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>System Online</span>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main style={{ flex: 1, padding: '32px' }}>
          <Outlet />
        </main>
      </div>
    </div>
  );
};

export default AdminLayout;
