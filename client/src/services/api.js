import axios from 'axios';
import hotToast from 'react-hot-toast';
import { TOKEN_KEY, ROLE_KEY, USER_KEY, SESSION_EXPIRY_KEY } from './storageKeys';

// Default to same-origin `/api`. That works both under the CRA dev server
// (which proxies /api to the backend, see package.json) and when the Express
// server serves the built app itself. Set REACT_APP_API_URL only when the API
// really lives on another origin.
const API_BASE_URL = process.env.REACT_APP_API_URL || '/api';

// Bare `fetch()` call sites (speech search, face detection) must build their
// URLs from this same base; hardcoding http://localhost:5000 worked in
// development and broke against any real deployment.
export { API_BASE_URL };

const api = axios.create({
  baseURL: API_BASE_URL,
  /*
   * A ceiling, so a server that never answers produces an error instead of a
   * button that spins forever. Generous, because prescription uploads go
   * through this same instance on slow connections; the sign-in page is what
   * this is really for, and there 60s is already far past "something is wrong".
   */
  timeout: 60000,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const role = localStorage.getItem(ROLE_KEY);
    const path = window.location.pathname;

    // Login endpoints must surface their own error instead of triggering a
    // redirect loop (a wrong password should not look like a lost session).
    const isAuthCall = /\/(login|verify-login-otp|verify-otp|register)$/.test(error.config?.url || '');

    if (status === 401 && !isAuthCall) {
      const onSellerArea = path.startsWith('/seller');
      const onAdminArea = path.startsWith('/admin');
      const onProtectedArea =
        onSellerArea ||
        onAdminArea ||
        path.startsWith('/staff') ||
        path.startsWith('/executive') ||
        path.startsWith('/manufacturer') ||
        path.startsWith('/delivery-partner') ||
        path.startsWith('/orders') ||
        path.startsWith('/cart') ||
        path.startsWith('/wishlist') ||
        path.startsWith('/profile');

      // Only drop the session when the user is actually inside an area that
      // requires it. A 401 from an optional call on a public page must not
      // log a signed-in seller out of their dashboard.
      if (onProtectedArea) {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(ROLE_KEY);
        localStorage.removeItem(USER_KEY);
        localStorage.removeItem(SESSION_EXPIRY_KEY);

        if (onSellerArea || role === 'seller') {
          window.location.href = '/seller/login';
        } else if (onAdminArea || role === 'admin') {
          window.location.href = '/admin/login';
        } else if (path.startsWith('/executive') || role === 'executive') {
          window.location.href = '/executive/login';
        } else if (path.startsWith('/delivery-partner') || role === 'deliveryPartner') {
          window.location.href = '/delivery-partner/login';
        } else if (path.startsWith('/manufacturer-seller') || role === 'manufacturerSeller') {
          window.location.href = '/manufacturer-seller/login';
        } else if (path.startsWith('/manufacturer') || role === 'manufacturer') {
          window.location.href = '/manufacturer/login';
        } else {
          window.location.href = '/login';
        }
      }
    }

    if (status === 429) {
      // Make throttling visible instead of failing silently.
      const message = error.response?.data?.message || 'Too many requests. Please wait a moment and try again.';
      return Promise.reject(Object.assign(error, { friendlyMessage: message }));
    }

    return Promise.reject(error);
  }
);

export const auth = {
  login: (email, password) => api.post('/auth/login', { email, password }),
  register: (data) => api.post('/auth/register', data),
  sendOTP: (phone) => api.post('/auth/send-otp', { phone }),
  verifyOTP: (phone, otp) => api.post('/auth/verify-otp', { phone, otp }),
  getMe: () => api.get('/auth/me'),
  updateProfile: (data) => api.put('/auth/update-profile', data),
  setDob: (data) => api.post('/auth/dob', data),
  mfaVerify: (data) => api.post('/mfa/verify', data),
  logout: () => api.post('/auth/logout'),
  // Idle window as the server enforces it, so the console's countdown cannot
  // disagree with the rule that ends the session.
  sessionPolicy: () => api.get('/auth/session-policy'),
  // Prescriptions
  getPrescriptions: () => api.get('/auth/prescriptions'),
  addPrescription: (data) => api.post('/auth/prescriptions', data),
  // Multipart variant used by the lens configurator; returns the stored URL.
  uploadPrescriptionFile: (formData) =>
    api.post('/auth/prescription-upload', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  updatePrescription: (id, data) => api.put(`/auth/prescriptions/${id}`, data),
  setDefaultPrescription: (id) => api.put(`/auth/prescriptions/${id}/default`, {}),
  deletePrescription: (id) => api.delete(`/auth/prescriptions/${id}`),
  // Addresses
  getAddresses: () => api.get('/auth/addresses'),
  addAddress: (data) => api.post('/auth/addresses', data),
  updateAddress: (id, data) => api.put(`/auth/addresses/${id}`, data),
  deleteAddress: (id) => api.delete(`/auth/addresses/${id}`),
};

export const payouts = {
  /* The figure the request button acts on - computed from orders, never a stored
     balance. */
  myEarnings: () => api.get('/payouts/my-earnings'),
  /* No amount is sent: the server derives it, so a forged body changes nothing. */
  request: () => api.post('/payouts/request'),
};

export const seller = {
  /* Seller stock listings. These sat under `admin` while the only page that
     calls them - SellerStock - imported `cart`, so every call threw
     "getMyStock is not a function" and the whole listing screen was dead. */
  // Seller stock listings
  getMyStock: (params) => api.get('/seller-stock', { params }),
  getStockCatalogue: () => api.get('/seller-stock/catalogue'),
  listStock: (data) => api.post('/seller-stock', data),
  updateStock: (id, data) => api.put(`/seller-stock/${id}`, data),
  deleteStock: (id) => api.delete(`/seller-stock/${id}`),
  // Price-change acceptance: proposals expire after a working-day window.
  getMyPriceChanges: () => api.get('/seller-stock/price-changes'),
  decideMyPriceChange: (stockId, decision, token) =>
    api.post(`/seller-stock/price-changes/${stockId}/decide`, { decision, token }),

  register: (data) => api.post('/seller/register', data),
  login: (email, password) => api.post('/seller/login', { email, password }),
  verifyOTP: (sellerId, otp) => api.post('/seller/verify-login-otp', { sellerId, otp }),
  getMe: () => api.get('/seller/me'),
  getOrders: (params) => api.get('/seller/orders', { params }),
  updateOrderStatus: (orderId, status) => api.put(`/seller/orders/${orderId}/status`, { status }),
  getAnalytics: (period) => api.get('/seller/analytics', { params: { period } }),
  getPickups: (params) => api.get('/seller/pickups', { params }),
  setOffer: (productId, data) => api.put(`/seller/products/${productId}/offer`, data),
  removeOffer: (productId) => api.delete(`/seller/products/${productId}/offer`),
  // Inventory management
  getInventory: (params) => api.get('/seller/inventory', { params }),
  addVariant: (productId, data) => api.post(`/seller/inventory/${productId}/variants`, data),
  updateVariant: (productId, variantId, data) => api.put(`/seller/inventory/${productId}/variants/${variantId}`, data),
  deleteVariant: (productId, variantId) => api.delete(`/seller/inventory/${productId}/variants/${variantId}`),
  bulkUpdateVariants: (updates) => api.post('/seller/inventory/bulk-variants', { updates }),
  // Returns management
  getReturns: (params) => api.get('/seller/returns', { params }),
  approveReturn: (returnId, data) => api.post(`/seller/returns/${returnId}/approve`, data),
  rejectReturn: (returnId, data) => api.post(`/seller/returns/${returnId}/reject`, data),
  // Analytics
  getInventoryAnalytics: (params) => api.get('/inventory-analytics/seller', { params }),
  getInventoryHealth: () => api.get('/inventory-analytics/seller/health'),
  getPendingProducts: (params) => api.get('/product-verification/pending', { params }),
  verifyProduct: (productId, data) => api.post(`/product-verification/${productId}/verify`, data),
  rejectProduct: (productId, data) => api.post(`/product-verification/${productId}/reject`, data),
  getVerificationStats: () => api.get('/product-verification/stats'),
  getReturnAnalytics: (params) => api.get('/return-analytics/seller', { params }),
  // Commission
  getMyCommission: (params) => api.get('/commission/my-commission', { params }),
};

export const products = {
  getAll: (params) => api.get('/products', { params }),
  getById: (id) => api.get(`/products/${id}`),
  create: (data) => api.post('/products', data),
  update: (id, data) => api.put(`/products/${id}`, data),
  delete: (id) => api.delete(`/products/${id}`),
  uploadImages: (id, formData) =>
    api.post(`/products/${id}/images`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  getBrands: (params) => api.get('/products/brands', { params }),
  getByCategory: (category, params) => api.get('/products', { params: { ...params, category } }),
  getOffers: (params) => api.get('/products/offers', { params }),
  getRandom: (params) => api.get('/products/random', { params }),
  getFilters: (params) => api.get('/products/filters', { params }),
  getRelated: (id) => api.get(`/products/${id}/related`),
};

export const orders = {
  create: (data) => api.post('/orders', data),
  // The bill computed by the server, from catalogue prices. Checkout displays
  // this instead of summing cart values itself, so the number a customer reads
  // is produced by the same code that will charge it.
  quote: (data) => api.post('/orders/quote', data),
  getAll: (params) => api.get('/orders', { params }),
  getById: (id) => api.get(`/orders/${id}`),
  cancel: (id, reason) => api.put(`/orders/${id}/cancel`, { reason }),
  return: (id, data) => api.post(`/orders/${id}/return`, data),
  review: (id, data) => api.post(`/orders/${id}/review`, data),
};

export const cart = {
  get: () => api.get('/cart'),
  add: (productId, quantity = 1, variant = null) => api.post('/cart/add', { productId, quantity, variant }),
  addWithLens: (payload) => api.post('/cart/add-lens', payload),
  addContactLens: (payload) => api.post('/cart/add-contact-lens', payload),
  update: (data) => api.put('/cart/update', data),
  updateQuantity: (productId, quantity, variant = null) => api.put('/cart/update', { productId, quantity, variant }),
  removeItem: (productId, variant) =>
    api.delete(`/cart/remove/${productId}${variant ? `?variant=${encodeURIComponent(variant)}` : ''}`),
  remove: (productId, variant) =>
    api.delete(`/cart/remove/${productId}${variant ? `?variant=${encodeURIComponent(variant)}` : ''}`),
  clear: () => api.delete('/cart/clear'),
};

export const payment = {
  createOrder: (data) => api.post('/payment/create-order', data),
  verify: (data) => api.post('/payment/verify', data),
};

export const wishlist = {
  get: () => api.get('/wishlist'),
  add: (productId) => api.post('/wishlist/add', { productId }),
  remove: (productId) => api.delete(`/wishlist/remove/${productId}`),
};

export const coupons = {
  getAll: () => api.get('/coupons'),
  validate: (code, orderAmount, items) => api.post('/coupons/validate', { code, orderAmount, items }),
};

export const blog = {
  getAll: (params) => api.get('/blogs', { params }),
  getBySlug: (slug) => api.get(`/blogs/${slug}`),
  create: (data) => api.post('/blogs', data),
  update: (id, data) => api.put(`/blogs/${id}`, data),
  delete: (id) => api.delete(`/blogs/${id}`),
  comment: (id, data) => api.post(`/blogs/${id}/comment`, data),
  like: (id) => api.post(`/blogs/${id}/like`),
};

export const help = {
  getAll: (params) => api.get('/help', { params }),
  getByCategory: (category) => api.get('/help', { params: { category } }),
  getById: (id) => api.get(`/help/${id}`),
  contact: (data) => api.post('/help/contact', data),
};

export const onboarding = {
  get: (token) => api.get(`/manufacturer/onboarding/${token}`),
  verify: (token) => api.post(`/manufacturer/onboarding/${token}/verify`, {}),
  otp: (token, body) => api.post(`/manufacturer/onboarding/${token}/otp`, body),
  update: (token, body) => api.post(`/manufacturer/onboarding/${token}/update`, body),
};

export const brandGst = {
  taxonomy: () => api.get('/brand-gst/taxonomy'),
  subcategories: (top) => api.get(`/brand-gst/subcategories/${encodeURIComponent(top)}`),
  /* What rate applies to a brand + category, and which rule decided it. */
  resolve: (params) => api.get('/brand-gst/resolve', { params }),
};

export const admin = {
  // sign-in audit: every attempt, every role, with filters + summary
  getAuthEvents: (params) => api.get('/admin/auth-events', { params }),
  securityAccounts: (params) => api.get('/admin/security/accounts', { params }),
  securityRecovery: (data) => api.post('/admin/security/recovery', data),
  threatWatch: (params) => api.get('/admin/threats', { params }),
  threatBlock: (data) => api.post('/admin/threats/block', data),
  threatUnblock: (data) => api.post('/admin/threats/unblock', data),
  securityAudit: (params) => api.get('/admin/security/audit', { params }),
  securityPermissions: () => api.get('/admin/security/permissions'),
  governanceMinors: (params) => api.get('/admin/governance/minors', { params }),

  dashboard: () => api.get('/admin/dashboard'),
  getUsers: (params) => api.get('/admin/users', { params }),
  getUserById: (id) => api.get(`/admin/users/${id}`),
  getUserOrders: (id) => api.get(`/admin/users/${id}/orders`),
  deleteUser: (id) => api.delete(`/admin/users/${id}`),
  banUser: (id, data) => api.put(`/admin/users/${id}/ban`, data),
  getSellers: (params) => api.get('/admin/sellers', { params }),
  getSellerById: (id) => api.get(`/admin/sellers/${id}`),
  getSellerProducts: (id) => api.get(`/admin/sellers/${id}/products`),
  getSellerOrders: (id) => api.get(`/admin/sellers/${id}/orders`),
  verifySeller: (id, status) => api.put(`/admin/sellers/${id}/verify`, { status }),
  deleteSeller: (id) => api.delete(`/admin/sellers/${id}`),
  banSeller: (id, data) => api.put(`/admin/sellers/${id}/ban`, data),
  getOrders: (params) => api.get('/admin/orders', { params }),
  getRevenue: (params) => api.get('/admin/revenue', { params }),
  createStaff: (data) => api.post('/admin/staff', data),
  getStaff: (params) => api.get('/admin/staff', { params }),
  deleteStaff: (id) => api.delete(`/admin/staff/${id}`),
  updateStaffPermissions: (id, permissions) => api.put(`/admin/staff/${id}/permissions`, { permissions }),
  getCoupons: (params) => api.get('/admin/coupons', { params }),
  createCoupon: (data) => api.post('/admin/coupons', data),
  updateCoupon: (id, data) => api.put(`/admin/coupons/${id}`, data),
  deleteCoupon: (id) => api.delete(`/admin/coupons/${id}`),
  getSellerPayouts: (params) => api.get('/admin/seller-payouts', { params }),
  /* The payout queue: search, filter, paginate. Completed payouts stay in it. */
  getPayoutQueue: (params) => api.get('/payouts/queue', { params }),
  /* GST rules by brand: list, save (upsert), delete. */
  getBrandGst: (params) => api.get('/brand-gst', { params }),
  saveBrandGst: (data) => api.post('/brand-gst', data),
  deleteBrandGst: (id) => api.delete(`/brand-gst/${id}`),
  approvePayout: (id) => api.patch(`/payouts/${id}/approve`),
  rejectPayout: (id, reason) => api.patch(`/payouts/${id}/reject`, { reason }),
  transferPayout: (id) => api.post(`/payouts/${id}/transfer`),
  getDelivery: (params) => api.get('/admin/delivery', { params }),
  getPickups: (params) => api.get('/admin/pickups', { params }),
  // Executives
  getExecutives: (params) => api.get('/admin/executives', { params }),
  createExecutive: (data) => api.post('/admin/executives', data),
  updateExecutive: (id, data) => api.put(`/admin/executives/${id}`, data),
  deleteExecutive: (id, force) => api.delete(`/admin/executives/${id}${force ? '?force=true' : ''}`),
  banExecutive: (id, data) => api.put(`/admin/executives/${id}/ban`, data),
  // Manufacturers
  getManufacturers: (params) => api.get('/admin/manufacturers', { params }),
  createManufacturer: (data) => api.post('/admin/manufacturers', data),
  getManufacturerUpdateRequests: () => api.get('/admin/manufacturer-update-requests'),
  getSystemMetrics: () => api.get('/admin/system/metrics'),
  recreateManufacturerInvitation: (id) => api.post(`/admin/manufacturers/${id}/recreate-invitation`, {}),
  resendManufacturerConfirmation: (id) => api.post(`/admin/manufacturers/${id}/resend-confirmation`, {}),
  updateManufacturer: (id, data) => api.put(`/admin/manufacturers/${id}`, data),
  deleteManufacturer: (id, force) => api.delete(`/admin/manufacturers/${id}${force ? '?force=true' : ''}`),
  deleteDeliveryPartner: (id, force) => api.delete(`/delivery-partner/${id}${force ? '?force=true' : ''}`),
  banManufacturer: (id, data) => api.put(`/admin/manufacturers/${id}/ban`, data),
  getManufacturerProducts: (id) => api.get(`/admin/manufacturers/${id}/products`),
  getManufacturerSellers: (id) => api.get(`/admin/manufacturers/${id}/sellers`),
  // Commissions
  getCommissions: () => api.get('/admin/commissions'),
  getCommissionSummary: (params) => api.get('/commission/summary', { params }),
  recordCommission: (orderId) => api.post(`/commission/record/${orderId}`),
  getPendingCommissions: () => api.get('/commission/pending'),
  getSellerCommissionDetails: (sellerId, params) => api.get(`/commission/seller/${sellerId}`, { params }),
  // Banners (device upload; server mounts these under /banners)
  getBanners: (params) => api.get('/banners', { params }),
  createBanner: (formData) => api.post('/banners', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  updateBanner: (id, formData) =>
    api.put(`/banners/${id}`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  deleteBanner: (id) => api.delete(`/banners/${id}`),
  // Order routing queue
  getRoutingQueue: (params) => api.get('/order-routing/queue', { params }),
  assignOrderToSeller: (orderId, sellerId, adminNotes) =>
    api.post(`/order-routing/${orderId}/assign`, { sellerId, adminNotes }),
  sweepRouting: () => api.post('/order-routing/sweep'),
  getRoutingForOrder: (orderId) => api.get(`/order-routing/${orderId}`),
  decidePriceChangeByToken: (stockId, token, decision) =>
    api.post(`/seller-stock/public/price-changes/${stockId}/decide`, { token, decision }),
  adminPriceChanges: (params) => api.get('/seller-stock/admin/price-changes', { params }),
  proposePriceChange: (stockId, newPrice, reason) =>
    api.post(`/seller-stock/admin/price-changes/${stockId}/propose`, { newPrice, reason }),
  overridePriceChange: (stockId, decision) =>
    api.post(`/seller-stock/admin/price-changes/${stockId}/override`, { decision }),

  // Return Analytics
  getPendingProducts: (params) => api.get('/product-verification/pending', { params }),
  verifyProduct: (productId, data) => api.post(`/product-verification/${productId}/verify`, data),
  rejectProduct: (productId, data) => api.post(`/product-verification/${productId}/reject`, data),
  getVerificationStats: () => api.get('/product-verification/stats'),
  getReturnAnalytics: (params) => api.get('/return-analytics/admin', { params }),
};

export const notifications = {
  getAll: (params) => api.get('/notifications', { params }),
  // named alias the bell uses; same endpoint, same params
  list: (params) => api.get('/notifications', { params }),
  markRead: (id) => api.put(`/notifications/${id}/read`),
  markAllRead: () => api.put('/notifications/read-all'),
};

export const saleEvents = {
  list: (params) => api.get('/sale-events', { params }),
  getAll: (params) => api.get('/sale-events', { params }),
  getById: (id) => api.get(`/sale-events/${id}`),
  create: (data) => api.post('/sale-events', data),
  update: (id, data) => api.put(`/sale-events/${id}`, data),
  delete: (id) => api.delete(`/sale-events/${id}`),
  toggle: (id) => api.post(`/sale-events/${id}/toggle`),
};

export const banners = {
  // admin console list accepts kit params (search/status/sort/window/page)
  getActive: () => api.get('/banners/active'),
  getBySlug: (slug) => api.get(`/banners/slug/${slug}`),
  // a banner's offer: the creative plus every product it covers
  getOffer: (slug) => api.get(`/banners/offer/${slug}`),
  getAll: (params) => api.get('/banners', { params }),
  create: (data) => api.post('/banners', data),
  update: (id, data) => api.put(`/banners/${id}`, data),
  delete: (id) => api.delete(`/banners/${id}`),
};

export const chatbot = {
  sendMessage: (message, context) => api.post('/chatbot/message', { message, context }),
  getKnowledgeBase: () => api.get('/chatbot/knowledge'),
  updateKnowledgeBase: (data) => api.put('/chatbot/knowledge', data),
  getSuggestions: (context) => api.post('/chatbot/suggestions', { context }),
};

export const deliveryPartner = {
  login: (email, password) => api.post('/delivery-partner/login', { email, password }),
  verifyOTP: (partnerId, otp) => api.post('/delivery-partner/verify-login-otp', { partnerId, otp }),
  getMe: () => api.get('/delivery-partner/me'),
  updateLocation: (latitude, longitude) => api.post('/delivery-partner/location', { latitude, longitude }),
  completeDelivery: (orderId) => api.post(`/delivery-partner/complete/${orderId}`),
  withdraw: (amount) => api.post('/delivery-partner/withdraw', { amount }),
  setAvailability: (isAvailable) => api.put('/delivery-partner/availability', { isAvailable }),
  getOffers: () => api.get('/delivery-partner/offers'),
  respondToOffer: (orderId, decision) => api.post(`/delivery-partner/offers/${orderId}/respond`, { decision }),
  reportIssue: (orderId, type, note) => api.post(`/delivery-partner/report/${orderId}`, { type, note }),
  getEarnings: (period) => api.get('/delivery-partner/payment/earnings', { params: { period } }),
  // Route optimization
  optimizeRoute: () => api.get('/delivery-route/optimize'),
  getRouteUpdates: (lat, lon) => api.get('/delivery-route/updates', { params: { lat, lon } }),
};

export const lensConfiguration = {
  create: (data) =>
    api.post('/lens-configuration', data, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  getByProduct: (productId) => api.get(`/lens-configuration/${productId}`),
  update: (id, data) =>
    api.put(`/lens-configuration/${id}`, data, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  delete: (id) => api.delete(`/lens-configuration/${id}`),
  getPricing: () => api.get('/lens-configuration/pricing/info'),
};

export const returns = {
  create: (data) => api.post('/returns', data),
  getUserReturns: () => api.get('/returns/user'),
  getSellerReturns: () => api.get('/returns/seller'),
  getAll: (params) => api.get('/returns', { params }),
  approve: (id, data) => api.post(`/returns/${id}/approve`, data),
  reject: (id, data) => api.post(`/returns/${id}/reject`, data),
  markPickedUp: (id) => api.post(`/returns/${id}/picked-up`),
  markReceived: (id) => api.post(`/returns/${id}/received`),
  processRefund: (id) => api.post(`/returns/${id}/refund`),
  // Customer return portal
  checkEligibility: (orderId) => api.get(`/customer-returns/eligibility/${orderId}`),
  uploadImages: (returnId, formData) =>
    api.post(`/customer-returns/${returnId}/images`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  getMyReturns: (params) => api.get('/customer-returns/my-returns', { params }),
  cancelReturn: (returnId) => api.post(`/customer-returns/${returnId}/cancel`),
};

export default api;

// Product Verification APIs
export const productVerification = {
  getPendingProducts: (params) => api.get('/product-verification/pending', { params }),
  verifyProduct: (productId, data) => api.post(`/product-verification/${productId}/verify`, data),
  rejectProduct: (productId, data) => api.post(`/product-verification/${productId}/reject`, data),
  getVerificationStats: () => api.get('/product-verification/stats'),
};

// Delivery Partner Payment APIs
export const deliveryPartnerPayment = {
  calculateFee: (distance) => api.get(`/delivery-partner/payment/calculate?distance=${distance}`),
  getEarnings: (period) => api.get(`/delivery-partner/payment/earnings?period=${period}`),
  processWithdrawal: (amount) => api.post('/delivery-partner/payment/withdraw', { amount }),
};

// Manufacturer Enhancement APIs
export const manufacturerEnhancements = {
  deleteSeller: (sellerId) => api.delete(`/manufacturer/sellers/${sellerId}`),
  banSeller: (sellerId, reason) => api.post(`/manufacturer/sellers/${sellerId}/ban`, { reason }),
  validateBulkUpload: (products) => api.post('/manufacturer/products/validate-bulk', { products }),
  getPendingProducts: () => api.get('/manufacturer/products/pending'),
  updatePendingProduct: (productId, data) => api.put(`/manufacturer/products/pending/${productId}`, data),
  deletePendingProduct: (productId) => api.delete(`/manufacturer/products/pending/${productId}`),
};

// Banner Management APIs
export const bannerManagement = {
  getAll: () => api.get('/banners'),
  create: (data) =>
    api.post('/banners', data, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  update: (id, data) =>
    api.put(`/banners/${id}`, data, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  delete: (id) => api.delete(`/banners/${id}`),
  getBySlug: (slug) => api.get(`/banners/slug/${slug}`),
};

// Executive Dashboard APIs
export const executive = {
  getDashboardStats: () => api.get('/executive/dashboard/stats'),
  getCustomers: () => api.get('/executive/customers'),
  getReports: () => api.get('/executive/reports'),
  getStaff: () => api.get('/executive/staff'),
  addStaff: (data) => api.post('/executive/staff', data),
  getAssignedDeliveries: () => api.get('/executive/deliveries/assigned'),
  getDeliveryDetails: (id) => api.get(`/executive/deliveries/${id}`),
  updateDeliveryStatus: (id, status) => api.put(`/executive/deliveries/${id}/status`, { status }),
  resolveDeliveryIssue: (id) => api.put(`/executive/deliveries/${id}/issue/resolve`),
  getTeam: () => api.get('/executive/staff'),
  addTeamMember: (data) => api.post('/executive/staff', data),
  updateTeamMember: (id, data) => api.put(`/executive/staff/${id}`, data),
  deactivateTeamMember: (id) => api.delete(`/executive/staff/${id}`),
};

// Manufacturers API (public)
export const manufacturers = {
  getAll: () => api.get('/manufacturers'),
  getById: (id) => api.get(`/manufacturers/${id}`),
  getProducts: (id) => api.get(`/manufacturers/${id}/products`),
};

/**
 * The prescription verification queue. Staff with the doc_verifier role and
 * admins only - a customer upload needs a human read before anyone glazes a
 * lens to it.
 */
export const prescriptionVerification = {
  pending: (params) => api.get('/prescription-verification/pending', { params }),
  all: (params) => api.get('/prescription-verification', { params }),
  approve: (id, notes) => api.post(`/prescription-verification/${id}/approve`, { notes }),
  attachDocument: (id, fileUrl, note) => api.patch(`/prescription-verification/${id}/document`, { fileUrl, note }),
  uploadFile: (formData) =>
    api.post('/auth/prescription-upload', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  reject: (id, reason) => api.post(`/prescription-verification/${id}/reject`, { reason }),
};

/*
 * One toast for the whole app.
 *
 * Two pages import `{ toast }` from this module and it was never exported here:
 * the build stops on the missing export, and until it stops the browsers using
 * those screens would throw `toast is not a function` on any success or failure
 * message while the page itself still looked fine. `react-hot-toast` is the
 * underlying library. It is wrapped rather than re-exported bare because the app
 * calls `toast.info`, which that library does not expose under that name.
 */
export const toast = {
  success: (message, options) => hotToast.success(message, options),
  error: (message, options) => hotToast.error(message, options),
  loading: (message, options) => hotToast.loading(message, options),
  custom: (render, options) => hotToast.custom(render, options),
  info: (message, options) => hotToast(message, { icon: '\u2139\uFE0F', duration: 3500, ...options }),
  /*
   * `toast.warn` was called for by the idle countdown and did not exist, so the
   * warning that exists to stop someone losing work would have thrown instead of
   * appearing. Styled as a warning rather than an error: nothing here went wrong
   * yet, which is the entire point of a countdown.
   */
  warn: (message, options) => hotToast(message, { icon: '\u23F1\uFE0F', duration: 6000, ...options }),
};

export const invoices = {
  mine: () => api.get('/invoices/mine'),
  sellerList: () => api.get('/invoices/seller'),
  get: (id) => api.get(`/invoices/${id}`),
  // blob download: bearer token cannot ride a bare window.open
  pdf: (id) => api.get(`/invoices/${id}/pdf`, { responseType: 'blob' }),
  resend: (id) => api.post(`/invoices/${id}/resend`),
  adminList: (params) => api.get('/invoices/admin/list', { params }),
  adminStats: () => api.get('/invoices/admin/stats'),
  adminByMonth: (params) => api.get('/invoices/admin/bymonth', { params }),
  ensure: (orderId) => api.post(`/invoices/admin/ensure/${orderId}`),
  taxRules: () => api.get('/invoices/tax-rules'),
  saveTaxRule: (body) => api.post('/invoices/tax-rules', body),
  deleteTaxRule: (id) => api.delete(`/invoices/tax-rules/${id}`),
};
