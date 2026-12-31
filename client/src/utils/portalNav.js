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
  { to: '/my-tasks', label: 'My tasks' },
];
export const MANUFACTURER_NAV = [
  { to: '/manufacturer/dashboard', label: 'Overview', end: true },
  { to: '/manufacturer/profile', label: 'Company profile' },
];
/*
 * A retailer IS a seller - same catalogue, same orders, same money - so its rail
 * lists the seller pages. They live under /seller/* and work for a retailer
 * because verifySeller resolves a retailer token to its own record; the pages
 * address req.seller._id, which is the id the retailer's products are filed under.
 */
/*
 * A manufacturer's retailer is a seller: same catalogue, same orders, same money.
 * The rail mirrors SELLER_NAV item for item so nothing a shop can do is missing
 * from a retail desk - the difference is the badge, not the toolset.
 */
export const MSeller_NAV = [
  { to: '/manufacturer-seller/dashboard', label: 'Overview', end: true },
  { to: '/manufacturer-seller/orders', label: 'Orders' },
  { to: '/manufacturer-seller/products', label: 'Products' },
  { to: '/manufacturer-seller/stock', label: 'Live stock' },
  { to: '/manufacturer-seller/inventory', label: 'Inventory' },
  { to: '/manufacturer-seller/brand-stock', label: 'Brand catalogue' },
  { to: '/manufacturer-seller/returns', label: 'Returns' },
  { to: '/manufacturer-seller/payouts', label: 'Payouts' },
  { to: '/manufacturer-seller/commission', label: 'Commission' },
  { to: '/manufacturer-seller/invoices', label: 'Invoices' },
  { to: '/manufacturer-seller/analytics', label: 'Sales analytics' },
  { to: '/manufacturer-seller/inventory-analytics', label: 'Inventory analytics' },
  { to: '/manufacturer-seller/return-analytics', label: 'Return analytics' },
  { to: '/manufacturer-seller/profile', label: 'Shop profile' },
];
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
  { to: '/my-tasks', label: 'My tasks' },
  { to: '/staff/prescriptions', label: 'Prescription checks', permission: 'verify_prescriptions' },
];

/** The rail for a staff role, minus anything it may not do. */
export const staffNavFor = (permissions = []) =>
  STAFF_NAV.filter((item) => !item.permission || permissions.includes(item.permission));
