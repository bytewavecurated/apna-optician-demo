/* One truth per console: what the desk rail contains. PortalFrame renders
   these; deep pages never re-declare navigation (the old pattern of every
   page carrying its own link list is exactly how consoles drift). */
export const SELLER_NAV = [
  { to: '/seller/dashboard', label: 'Overview', end: true },
  { to: '/seller/orders', label: 'Orders' },
  { to: '/seller/products', label: 'Products' },
  { to: '/seller/stock', label: 'Live stock' },
  { to: '/seller/inventory', label: 'Inventory' },
  { to: '/seller/brand-stock', label: 'Brand catalogue' },
  { to: '/seller/returns', label: 'Returns' },
  { to: '/seller/payouts', label: 'Payouts' },
  { to: '/seller/commission', label: 'Commission' },
  { to: '/seller/invoices', label: 'Invoices' },
  { to: '/seller/analytics', label: 'Sales analytics' },
  { to: '/seller/inventory-analytics', label: 'Inventory analytics' },
  { to: '/seller/return-analytics', label: 'Return analytics' },
  { to: '/seller/profile', label: 'Shop profile' },
];
export const EXECUTIVE_NAV = [
  { to: '/executive/dashboard', label: 'Desk', end: true },
  { to: '/executive/deliveries', label: 'Deliveries' },
  { to: '/executive/customers', label: 'Customers' },
  { to: '/executive/reports', label: 'Reports' },
  { to: '/executive/team', label: 'Team' },
];
export const MANUFACTURER_NAV = [
  { to: '/manufacturer/dashboard', label: 'Overview', end: true },
  { to: '/manufacturer/profile', label: 'Company profile' },
];
/*
 * A retailer console only has an overview route today. The rail used to list
 * Products, Orders, Inventory, Payouts and Profile because a retailer IS a seller
 * and ought to have them - but the routes were never built, so every one of those
 * links led to the catch-all and back to the sign-in page. A rail that offers
 * doors which do not open is worse than a short one: it reads as a broken
 * console rather than an unfinished one.
 *
 * They go back in the same commit that adds the pages.
 */
export const MSeller_NAV = [{ to: '/manufacturer-seller/dashboard', label: 'Overview', end: true }];
export const PARTNER_NAV = [
  { to: '/delivery-partner/dashboard', label: 'Runs', end: true },
  { to: '/delivery-partner/route-optimization', label: 'Route planner' },
  { to: '/delivery-partner/earnings', label: 'Earnings' },
  { to: '/delivery-partner/payouts', label: 'Payouts' },
];
/*
 * The prescription queue is a verifier's job. A seller_manager has no such
 * permission, so offering the link and then refusing the action on arrival is a
 * dead end - the rail is built per permission instead.
 */
export const STAFF_NAV = [
  { to: '/staff', label: 'Workspace', end: true },
  { to: '/staff/prescriptions', label: 'Prescription checks', permission: 'verify_prescriptions' },
];

/** The rail for a staff role, minus anything it may not do. */
export const staffNavFor = (permissions = []) =>
  STAFF_NAV.filter((item) => !item.permission || permissions.includes(item.permission));
