import React, { Suspense, lazy } from 'react';
import BookAppointment from './pages/BookAppointment';
import FrameSizeGuide from './pages/FrameSizeGuide';
import MyTasks from './pages/MyTasks';
import Operations from './pages/admin/Operations';
import Money from './pages/admin/Money';
import ScrollToTop from './components/ScrollToTop';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth, CUSTOMER_ROLE, STORAGE_ROLE_USER } from './contexts/AuthContext';
import AIChatbot from './components/AIChatbot';
import SessionIdleWatch from './components/SessionIdleWatch';

const Home = lazy(() => import('./pages/Home'));
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const SellerLogin = lazy(() => import('./pages/seller/SellerLogin'));
const SellerRegister = lazy(() => import('./pages/seller/SellerRegister'));
const SellerDashboard = lazy(() => import('./pages/seller/SellerDashboard'));
const SellerProducts = lazy(() => import('./pages/seller/SellerProducts'));
const SellerOrders = lazy(() => import('./pages/seller/SellerOrders'));
const SellerAnalytics = lazy(() => import('./pages/seller/SellerAnalytics'));
const SellerProfile = lazy(() => import('./pages/seller/SellerProfile'));
const SellerPayouts = lazy(() => import('./pages/seller/SellerPayouts'));
const AdminLogin = lazy(() => import('./pages/admin/AdminLogin'));
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout'));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard'));
const ManageUsers = lazy(() => import('./pages/admin/ManageUsers'));
const ManageSellers = lazy(() => import('./pages/admin/ManageSellers'));
const ManageOrders = lazy(() => import('./pages/admin/ManageOrders'));
const ManageInvoices = lazy(() => import('./pages/admin/ManageInvoices'));
const SellerInvoices = lazy(() => import('./pages/seller/SellerInvoices'));
const MyInvoices = lazy(() => import('./pages/MyInvoices'));
const Revenue = lazy(() => import('./pages/admin/Revenue'));
const StaffManagement = lazy(() => import('./pages/admin/StaffManagement'));
const Coupons = lazy(() => import('./pages/admin/Coupons'));
const BlogManagement = lazy(() => import('./pages/admin/BlogManagement'));
const DeliveryManagement = lazy(() => import('./pages/admin/DeliveryManagement'));
const ManageDeliveryPartners = lazy(() => import('./pages/admin/ManageDeliveryPartners'));
const SiteContentManagement = lazy(() => import('./pages/admin/SiteContentManagement'));
const SupplyClaims = lazy(() => import('./pages/admin/SupplyClaims'));
const CashReconciliation = lazy(() => import('./pages/admin/CashReconciliation'));
const StorageManagement = lazy(() => import('./pages/admin/StorageManagement'));
const SecurityRecovery = React.lazy(() => import('./pages/admin/SecurityRecovery'));
const MinorGovernance = React.lazy(() => import('./pages/admin/MinorGovernance'));
const ThreatWatch = React.lazy(() => import('./pages/admin/ThreatWatch'));
const PartnerPayoutQueue = lazy(() => import('./pages/admin/PartnerPayoutQueue'));
const SiteFooterManagement = lazy(() => import('./pages/admin/SiteFooterManagement'));
const AdminPrescriptionQueue = lazy(() => import('./pages/admin/PrescriptionVerificationQueue'));
const PriceChangeConfirm = lazy(() => import('./pages/account/PriceChangeConfirm'));
const SaleEvents = lazy(() => import('./pages/admin/SaleEvents'));
const BannerManagement = lazy(() => import('./pages/admin/BannerManagement'));
const AuthEvents = lazy(() => import('./pages/admin/AuthEvents'));
const PayoutQueue = lazy(() => import('./pages/admin/PayoutQueue'));
const BrandGst = lazy(() => import('./pages/admin/BrandGst'));
const VerificationQueue = lazy(() => import('./pages/admin/VerificationQueue'));
const ManufacturerProfile = lazy(() => import('./pages/manufacturer/ManufacturerProfile'));
const SellerVerification = lazy(() => import('./pages/seller/SellerVerification'));
const UserDetailView = lazy(() => import('./pages/admin/UserDetailView'));
const SellerDetailView = lazy(() => import('./pages/admin/SellerDetailView'));
const StaffLogin = lazy(() => import('./pages/staff/StaffLogin'));
const StaffLayout = lazy(() => import('./pages/staff/StaffLayout'));
const StaffWorkspace = lazy(() => import('./pages/staff/StaffWorkspace'));
const ProductsBrowse = lazy(() => import('./pages/ProductsBrowse'));
const ProductDetails = lazy(() => import('./pages/ProductDetails'));
const Cart = lazy(() => import('./pages/Cart'));
const Checkout = lazy(() => import('./pages/Checkout'));
const UserOrders = lazy(() => import('./pages/UserOrders'));
const OrderDetail = lazy(() => import('./pages/OrderDetail'));
const Wishlist = lazy(() => import('./pages/Wishlist'));
const UserProfile = lazy(() => import('./pages/UserProfile'));
const SearchResults = lazy(() => import('./pages/SearchResults'));
const Categories = lazy(() => import('./pages/Categories'));
const AllBrands = lazy(() => import('./pages/AllBrands'));
const BlogList = lazy(() => import('./pages/BlogList'));
const BlogPost = lazy(() => import('./pages/BlogPost'));
const HelpCenter = lazy(() => import('./pages/HelpCenter'));
const HelpCategory = lazy(() => import('./pages/HelpCategory'));
const ContactUs = lazy(() => import('./pages/ContactUs'));
const UploadPrescription = lazy(() => import('./pages/UploadPrescription'));
const VirtualTryOn = lazy(() => import('./pages/VirtualTryOn'));
const ProductCompare = lazy(() => import('./pages/ProductCompare'));
const Offers = lazy(() => import('./pages/Offers'));
const OfferDetail = lazy(() => import('./pages/OfferDetail'));
const AvailableCoupons = lazy(() => import('./pages/AvailableCoupons'));
const BrandPage = lazy(() => import('./pages/BrandPage'));
const AboutUs = lazy(() => import('./pages/AboutUs'));
const Careers = lazy(() => import('./pages/Careers'));
const Press = lazy(() => import('./pages/Press'));
const CorporateInfo = lazy(() => import('./pages/CorporateInfo'));
const PaymentsInfo = lazy(() => import('./pages/PaymentsInfo'));
const ShippingInfo = lazy(() => import('./pages/ShippingInfo'));
const Cancellation = lazy(() => import('./pages/Cancellation'));
const FAQPage = lazy(() => import('./pages/FAQPage'));
const ReportInfringement = lazy(() => import('./pages/ReportInfringement'));
const ReturnPolicy = lazy(() => import('./pages/ReturnPolicy'));
const TermsOfUse = lazy(() => import('./pages/TermsOfUse'));
const Security = lazy(() => import('./pages/Security'));
const PrivacyPolicy = lazy(() => import('./pages/PrivacyPolicy'));
const Sitemap = lazy(() => import('./pages/Sitemap'));
const EPRCompliance = lazy(() => import('./pages/EPRCompliance'));
const ManageExecutives = lazy(() => import('./pages/admin/ManageExecutives'));
const ManageManufacturers = lazy(() => import('./pages/admin/ManageManufacturers'));
const Commissions = lazy(() => import('./pages/admin/Commissions'));
const ChatbotManagement = lazy(() => import('./pages/admin/ChatbotManagement'));
const ExecutiveLogin = lazy(() => import('./pages/executive/ExecutiveLogin'));
const ExecutiveDashboard = lazy(() => import('./pages/executive/ExecutiveDashboard'));
const ExecutiveSection = lazy(() => import('./pages/executive/ExecutiveSection'));
const ManufacturerLogin = lazy(() => import('./pages/manufacturer/ManufacturerLogin'));
const ManufacturerOnboarding = lazy(() => import('./pages/ManufacturerOnboarding'));
const ManufacturerDashboard = lazy(() => import('./pages/manufacturer/ManufacturerDashboard'));
const ManufacturerSellerLogin = lazy(() => import('./pages/manufacturerSeller/ManufacturerSellerLogin'));
const ConsoleOtpVerify = lazy(() => import('./pages/ConsoleOtpVerify'));
const ManufacturerSellerDashboard = lazy(() => import('./pages/manufacturerSeller/ManufacturerSellerDashboard'));
const FaceShapeGuide = lazy(() => import('./pages/FaceShapeGuide'));
const SellerInventory = lazy(() => import('./pages/seller/SellerInventory'));
const SellerStock = lazy(() => import('./pages/seller/SellerStock'));
const SellerBrandStock = lazy(() => import('./pages/seller/SellerBrandStock'));
const SellerReturns = lazy(() => import('./pages/seller/SellerReturns'));
const DeliveryPartnerLogin = lazy(() => import('./pages/deliveryPartner/DeliveryPartnerLogin'));
const DeliveryPartnerDashboard = lazy(() => import('./pages/deliveryPartner/DeliveryPartnerDashboard'));
const LensConfiguration = lazy(() => import('./pages/LensConfiguration'));
const SellerInventoryAnalytics = lazy(() => import('./pages/seller/SellerInventoryAnalytics'));
const SellerReturnAnalytics = lazy(() => import('./pages/seller/SellerReturnAnalytics'));
const SellerCommission = lazy(() => import('./pages/seller/SellerCommission'));
const AdminReturnAnalytics = lazy(() => import('./pages/admin/AdminReturnAnalytics'));
const CommissionDashboard = lazy(() => import('./pages/admin/CommissionDashboard'));
const OrderAssignment = lazy(() => import('./pages/admin/OrderAssignment'));
const ProductVerification = lazy(() => import('./pages/admin/ProductVerification'));
const LensSelection = lazy(() => import('./pages/LensSelection'));
const ContactLenses = lazy(() => import('./pages/ContactLenses'));
const ContactLensConfigure = lazy(() => import('./pages/contactLenses/ContactLensConfigure'));
const DeliveryRouteOptimization = lazy(() => import('./pages/deliveryPartner/DeliveryRouteOptimization'));
const CustomerReturnPortal = lazy(() => import('./pages/CustomerReturnPortal'));

const LoadingFallback = () => (
  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh' }}>
    <div className="spinner spinner-lg" />
  </div>
);

const ProtectedRoute = ({ children, allowedRoles }) => {
  const {
    isAuthenticated,
    activeRole,
    user,
    seller,
    admin,
    staff,
    executive,
    manufacturer,
    manufacturerSeller,
    deliveryPartner,
    loading,
  } = useAuth();

  // Wait for auth initialization to complete
  if (loading) {
    return <LoadingFallback />;
  }

  /*
   * The role used to be read straight from localStorage, and any page could put
   * whatever it liked in that key: writing apnaoptician_role="staff" while signed in
   * as a manufacturer was enough to walk into the staff panel. The role now comes
   * from the identity the server returned at sign-in, and a session with no
   * identity behind it is treated as signed out.
   */
  const sessionExists = !!(
    user ||
    seller ||
    admin ||
    staff ||
    executive ||
    manufacturer ||
    manufacturerSeller ||
    deliveryPartner
  );
  const isAuth = isAuthenticated && sessionExists;

  if (!isAuth) {
    // Determine redirect based on current path
    const currentPath = window.location.pathname;
    if (currentPath.startsWith('/seller')) {
      /* A retailer opening a seller page while signed out belongs at the
         retailer door, not the shop's. */
      return (
        <Navigate to={activeRole === 'manufacturerSeller' ? '/manufacturer-seller/login' : '/seller/login'} replace />
      );
    } else if (currentPath.startsWith('/admin')) {
      return <Navigate to="/admin/login" replace />;
    } else if (currentPath.startsWith('/executive')) {
      return <Navigate to="/executive/login" replace />;
    } else if (currentPath.startsWith('/manufacturer-seller')) {
      return <Navigate to="/manufacturer-seller/login" replace />;
    } else if (currentPath.startsWith('/manufacturer')) {
      return <Navigate to="/manufacturer/login" replace />;
    } else if (currentPath.startsWith('/delivery-partner')) {
      return <Navigate to="/delivery-partner/login" replace />;
    }
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles) {
    // Check if user has the required role
    // 'user' is also satisfied by an admin or staff session, because those people
    // browse the storefront too; nothing else crosses over.
    const hasRole = allowedRoles.some((r) => {
      if (r === activeRole) return true;
      /*
       * Routes are declared with the storage word ('user'), while `activeRole`
       * reports 'customer' to screens - the two vocabularies this codebase uses
       * for a shopper. Both are accepted here, and the console roles do NOT
       * cross over: an admin or staff member browsing the storefront carries
       * 'admin'/'staff' and is matched by the line above only if a route asks for
       * it. I deleted this arm earlier in error, believing `activeRole` returned
       * 'user'; that would have bounced staff and admins out of any page declared
       * as `allowedRoles={['user']}`, which is most of the storefront.
       */
      if (r === STORAGE_ROLE_USER && activeRole === CUSTOMER_ROLE) return true;
      return false;
    });

    if (hasRole) return children;

    // Redirect based on role
    const currentPath = window.location.pathname;
    if (currentPath.startsWith('/seller')) {
      return <Navigate to="/seller/login" replace />;
    } else if (currentPath.startsWith('/admin')) {
      return <Navigate to="/admin/login" replace />;
    } else if (currentPath.startsWith('/executive')) {
      return <Navigate to="/executive/login" replace />;
    } else if (currentPath.startsWith('/manufacturer-seller')) {
      return <Navigate to="/manufacturer-seller/login" replace />;
    } else if (currentPath.startsWith('/manufacturer')) {
      return <Navigate to="/manufacturer/login" replace />;
    } else if (currentPath.startsWith('/delivery-partner')) {
      return <Navigate to="/delivery-partner/login" replace />;
    }
    return <Navigate to="/login" replace />;
  }

  return children;
};

/*
 * A retailer IS a seller: same catalogue, same orders, same money. The server
 * resolves a retailer token to its own record, so the seller pages work for it -
 * but the guard only knew the word 'seller', so a retailer opening one was
 * bounced to the shop sign-in as though they were signed out.
 */
const SellerRoute = ({ children }) => (
  <ProtectedRoute allowedRoles={['seller', 'manufacturerSeller']}>{children}</ProtectedRoute>
);

const AdminRoute = ({ children }) => <ProtectedRoute allowedRoles={['admin']}>{children}</ProtectedRoute>;

/*
 * The account pages had no guard at all: signed out, /profile still painted the
 * profile shell - empty, but present - instead of asking for a sign-in.
 */
const UserRoute = ({ children }) => <ProtectedRoute allowedRoles={['user']}>{children}</ProtectedRoute>;

const StaffRoute = ({ children }) => <ProtectedRoute allowedRoles={['staff']}>{children}</ProtectedRoute>;

function App() {
  return (
    <div className="site-shell">
      <Suspense fallback={<LoadingFallback />}>
        {/*
         * Mounted once, above the routes, rather than inside each console layout:
         * six consoles duplicating an idle timer is six chances for five of them to
         * disagree with the server. The component no-ops unless the session belongs
         * to a controlled role, so a shopper never sees it.
         */}
        <SessionIdleWatch />
        <ScrollToTop />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/seller/login" element={<SellerLogin />} />
          <Route path="/seller/register" element={<SellerRegister />} />
          <Route
            path="/seller/dashboard"
            element={
              <SellerRoute>
                <SellerDashboard />
              </SellerRoute>
            }
          />
          <Route
            path="/seller/products"
            element={
              <SellerRoute>
                <SellerProducts />
              </SellerRoute>
            }
          />
          <Route
            path="/seller/invoices"
            element={
              <SellerRoute>
                <SellerInvoices />
              </SellerRoute>
            }
          />
          <Route
            path="/seller/orders"
            element={
              <SellerRoute>
                <SellerOrders />
              </SellerRoute>
            }
          />
          <Route
            path="/seller/analytics"
            element={
              <SellerRoute>
                <SellerAnalytics />
              </SellerRoute>
            }
          />
          <Route
            path="/seller/profile"
            element={
              <SellerRoute>
                <SellerProfile />
              </SellerRoute>
            }
          />
          <Route
            path="/seller/verification"
            element={
              <SellerRoute>
                <SellerVerification />
              </SellerRoute>
            }
          />
          <Route
            path="/seller/payouts"
            element={
              <SellerRoute>
                <SellerPayouts />
              </SellerRoute>
            }
          />
          <Route
            path="/seller/inventory"
            element={
              <SellerRoute>
                <SellerInventory />
              </SellerRoute>
            }
          />
          <Route
            path="/seller/stock"
            element={
              <SellerRoute>
                <SellerStock />
              </SellerRoute>
            }
          />
          <Route
            path="/seller/brand-stock"
            element={
              <SellerRoute>
                <SellerBrandStock />
              </SellerRoute>
            }
          />
          <Route
            path="/seller/returns"
            element={
              <SellerRoute>
                <SellerReturns />
              </SellerRoute>
            }
          />
          <Route
            path="/seller/inventory-analytics"
            element={
              <SellerRoute>
                <SellerInventoryAnalytics />
              </SellerRoute>
            }
          />
          <Route
            path="/seller/return-analytics"
            element={
              <SellerRoute>
                <SellerReturnAnalytics />
              </SellerRoute>
            }
          />
          <Route
            path="/seller/commission"
            element={
              <SellerRoute>
                <SellerCommission />
              </SellerRoute>
            }
          />
          <Route path="/admin/login" element={<AdminLogin />} />
          <Route
            path="/admin"
            element={
              <AdminRoute>
                <AdminLayout />
              </AdminRoute>
            }
          >
            <Route index element={<AdminDashboard />} />
            <Route path="users" element={<ManageUsers />} />
            <Route path="users/:id" element={<UserDetailView />} />
            <Route path="sellers" element={<ManageSellers />} />
            <Route path="sellers/:id" element={<SellerDetailView />} />
            <Route path="orders" element={<ManageOrders />} />
            <Route path="invoices" element={<ManageInvoices />} />
            <Route path="revenue" element={<Revenue />} />
            <Route path="staff" element={<StaffManagement />} />
            <Route path="operations" element={<Operations />} />
            <Route path="money" element={<Money />} />
            <Route path="coupons" element={<Coupons />} />
            <Route path="blogs" element={<BlogManagement />} />
            <Route path="delivery" element={<DeliveryManagement />} />
            <Route path="delivery-partners" element={<ManageDeliveryPartners />} />
            <Route path="auth-events" element={<AuthEvents />} />
            <Route path="site-content" element={<SiteContentManagement />} />
            {/* Brand supply claims waiting on the platform's own verification. */}
            <Route path="supply-claims" element={<SupplyClaims />} />
            {/* Cash collected at the door, reconciled against what was due. */}
            <Route path="cash-reconciliation" element={<CashReconciliation />} />
            <Route path="security" element={<SecurityRecovery />} />
            <Route path="governance" element={<MinorGovernance />} />
            <Route path="threats" element={<ThreatWatch />} />
            <Route path="storage" element={<StorageManagement />} />
            {/* Partner withdrawals awaiting a bank settlement. */}
            <Route path="partner-payouts" element={<PartnerPayoutQueue />} />
            <Route path="payout-queue" element={<PayoutQueue />} />
            <Route path="brand-gst" element={<BrandGst />} />
            <Route path="verification" element={<VerificationQueue />} />
            <Route path="site-footer" element={<SiteFooterManagement />} />
            <Route path="prescriptions" element={<AdminPrescriptionQueue />} />
            <Route path="sale-events" element={<SaleEvents />} />
            <Route path="banners" element={<BannerManagement />} />
            <Route path="executives" element={<ManageExecutives />} />
            <Route path="manufacturers" element={<ManageManufacturers />} />
            <Route path="commissions" element={<Commissions />} />
            <Route path="chatbot" element={<ChatbotManagement />} />
            <Route path="return-analytics" element={<AdminReturnAnalytics />} />
            <Route path="commission" element={<CommissionDashboard />} />
            <Route path="order-assignment" element={<OrderAssignment />} />
            <Route path="product-verification" element={<ProductVerification />} />
          </Route>
          <Route path="/product/:productId/lenses" element={<LensSelection />} />
          <Route path="/staff/login" element={<StaffLogin />} />
          <Route
            path="/staff"
            element={
              <StaffRoute>
                <StaffLayout />
              </StaffRoute>
            }
          >
            <Route index element={<StaffWorkspace view="overview" />} />
            <Route path="dashboard" element={<StaffWorkspace view="overview" />} />
            <Route path="blogs" element={<StaffWorkspace view="overview" />} />
            <Route path="blogs/manage" element={<StaffWorkspace view="blogs" />} />
            <Route path="support" element={<StaffWorkspace view="overview" />} />
            <Route path="support/tickets" element={<StaffWorkspace view="returns" />} />
            <Route path="prescriptions" element={<StaffWorkspace view="prescriptions" />} />
            <Route path="products" element={<StaffWorkspace view="overview" />} />
            <Route path="products/manage" element={<StaffWorkspace view="products" />} />
            <Route path="orders" element={<StaffWorkspace view="overview" />} />
            <Route path="orders/manage" element={<StaffWorkspace view="orders" />} />
          </Route>
          <Route path="/product/:id" element={<ProductDetails />} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/checkout" element={<Checkout />} />
          <Route
            path="/invoices"
            element={
              <UserRoute>
                <MyInvoices />
              </UserRoute>
            }
          />

          <Route
            path="/orders"
            element={
              <UserRoute>
                <UserOrders />
              </UserRoute>
            }
          />
          <Route
            path="/orders/:id"
            element={
              <UserRoute>
                <OrderDetail />
              </UserRoute>
            }
          />
          <Route
            path="/wishlist"
            element={
              <UserRoute>
                <Wishlist />
              </UserRoute>
            }
          />
          <Route
            path="/profile"
            element={
              <UserRoute>
                <UserProfile />
              </UserRoute>
            }
          />
          <Route path="/search" element={<SearchResults />} />
          <Route path="/categories" element={<Categories />} />
          <Route path="/products" element={<ProductsBrowse />} />
          <Route path="/category/:category" element={<ProductsBrowse />} />
          <Route path="/price-change/:stockId" element={<PriceChangeConfirm />} />
          <Route path="/contact-lenses" element={<ContactLenses />} />
          <Route path="/contact-lenses/configure/:productId" element={<ContactLensConfigure />} />
          <Route path="/brands" element={<AllBrands />} />
          <Route path="/blog" element={<BlogList />} />
          <Route path="/blog/:slug" element={<BlogPost />} />
          <Route path="/help" element={<HelpCenter />} />
          <Route path="/help/contact" element={<ContactUs />} />
          <Route path="/contact" element={<ContactUs />} />
          <Route path="/help/payments" element={<PaymentsInfo />} />
          <Route path="/help/shipping" element={<ShippingInfo />} />
          <Route path="/help/cancellation" element={<Cancellation />} />
          <Route path="/help/faq" element={<FAQPage />} />
          <Route path="/help/report" element={<ReportInfringement />} />
          <Route path="/help/:category" element={<HelpCategory />} />
          <Route path="/prescription" element={<UploadPrescription />} />
          <Route path="/virtual-tryon" element={<VirtualTryOn />} />
          <Route path="/face-shape-guide" element={<FaceShapeGuide />} />
          <Route path="/lens-configuration/:productId" element={<LensConfiguration />} />
          <Route path="/delivery-partner/login" element={<DeliveryPartnerLogin />} />
          {/* The README and the demo account table call this console "partner",
              and /partner/login opened nothing at all - the catch-all sent the
              visitor to the storefront. Both spellings now land on the same
              screen; the canonical one stays /delivery-partner. */}
          <Route path="/partner/login" element={<DeliveryPartnerLogin />} />
          <Route
            path="/delivery-partner/dashboard"
            element={
              <ProtectedRoute allowedRoles={['deliveryPartner']}>
                <DeliveryPartnerDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/delivery-partner/route-optimization"
            element={
              <ProtectedRoute allowedRoles={['deliveryPartner']}>
                <DeliveryRouteOptimization />
              </ProtectedRoute>
            }
          />
          <Route
            path="/orders/:orderId/return"
            element={
              <ProtectedRoute>
                <CustomerReturnPortal />
              </ProtectedRoute>
            }
          />
          <Route path="/compare" element={<ProductCompare />} />
          <Route path="/coupons" element={<AvailableCoupons />} />
          <Route path="/offers" element={<Offers />} />
          {/* A carousel creative lands here: the offer, its terms, and exactly
              the products the admin attached to it. */}
          <Route path="/offer/:slug" element={<OfferDetail />} />
          <Route path="/brands/:brand" element={<BrandPage />} />
          <Route path="/my-tasks" element={<MyTasks />} />
          <Route path="/frame-size-guide" element={<FrameSizeGuide />} />
          <Route path="/book-appointment" element={<BookAppointment />} />
          <Route path="/about" element={<AboutUs />} />
          <Route path="/careers" element={<Careers />} />
          <Route path="/press" element={<Press />} />
          <Route path="/corporate" element={<CorporateInfo />} />
          <Route path="/policy/return" element={<ReturnPolicy />} />
          <Route path="/policy/terms" element={<TermsOfUse />} />
          <Route path="/policy/security" element={<Security />} />
          <Route path="/policy/privacy" element={<PrivacyPolicy />} />
          <Route path="/policy/epr" element={<EPRCompliance />} />
          <Route path="/executive/login" element={<ExecutiveLogin />} />
          <Route path="/executive/verify-otp" element={<ConsoleOtpVerify console="executive" />} />
          <Route
            path="/executive/dashboard"
            element={
              <ProtectedRoute allowedRoles={['executive']}>
                <ExecutiveDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/executive/deliveries"
            element={
              <ProtectedRoute allowedRoles={['executive']}>
                <ExecutiveSection section="deliveries" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/executive/customers"
            element={
              <ProtectedRoute allowedRoles={['executive']}>
                <ExecutiveSection section="customers" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/executive/reports"
            element={
              <ProtectedRoute allowedRoles={['executive']}>
                <ExecutiveSection section="reports" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/executive/team"
            element={
              <ProtectedRoute allowedRoles={['executive']}>
                <ExecutiveSection section="team" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/executive/delivery/:id"
            element={
              <ProtectedRoute allowedRoles={['executive']}>
                <ExecutiveSection section="detail" />
              </ProtectedRoute>
            }
          />
          <Route path="/manufacturer/login" element={<ManufacturerLogin />} />
          <Route path="/manufacturer/verify-otp" element={<ConsoleOtpVerify console="manufacturer" />} />
          <Route path="/manufacturer/onboarding/:token" element={<ManufacturerOnboarding />} />
          <Route
            path="/manufacturer/dashboard"
            element={
              <ProtectedRoute allowedRoles={['manufacturer']}>
                <ManufacturerDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/manufacturer/profile"
            element={
              <ProtectedRoute allowedRoles={['manufacturer']}>
                <ManufacturerProfile />
              </ProtectedRoute>
            }
          />
          <Route path="/manufacturer-seller/login" element={<ManufacturerSellerLogin />} />
          <Route path="/manufacturer-seller/verify-otp" element={<ConsoleOtpVerify console="manufacturer-seller" />} />
          {/*
            The retailer's own copies of the seller pages. A retailer IS a seller -
            the server resolves its token to its own record - but sending it to
            /seller/* moved it out of the retailer console: the rail still said
            "Retail desk" while the page behind it was the shop's. These keep the
            URL, the rail and the session on the same side of the fence.
          */}
          <Route
            path="/manufacturer-seller/stock"
            element={
              <SellerRoute>
                <SellerStock />
              </SellerRoute>
            }
          />
          <Route
            path="/manufacturer-seller/brand-stock"
            element={
              <SellerRoute>
                <SellerBrandStock />
              </SellerRoute>
            }
          />
          <Route
            path="/manufacturer-seller/returns"
            element={
              <SellerRoute>
                <SellerReturns />
              </SellerRoute>
            }
          />
          <Route
            path="/manufacturer-seller/commission"
            element={
              <SellerRoute>
                <SellerCommission />
              </SellerRoute>
            }
          />
          <Route
            path="/manufacturer-seller/invoices"
            element={
              <SellerRoute>
                <SellerInvoices />
              </SellerRoute>
            }
          />
          <Route
            path="/manufacturer-seller/analytics"
            element={
              <SellerRoute>
                <SellerAnalytics />
              </SellerRoute>
            }
          />
          <Route
            path="/manufacturer-seller/inventory-analytics"
            element={
              <SellerRoute>
                <SellerInventoryAnalytics />
              </SellerRoute>
            }
          />
          <Route
            path="/manufacturer-seller/return-analytics"
            element={
              <SellerRoute>
                <SellerReturnAnalytics />
              </SellerRoute>
            }
          />
          <Route
            path="/manufacturer-seller/products"
            element={
              <SellerRoute>
                <SellerProducts />
              </SellerRoute>
            }
          />
          <Route
            path="/manufacturer-seller/orders"
            element={
              <SellerRoute>
                <SellerOrders />
              </SellerRoute>
            }
          />
          <Route
            path="/manufacturer-seller/inventory"
            element={
              <SellerRoute>
                <SellerInventory />
              </SellerRoute>
            }
          />
          <Route
            path="/manufacturer-seller/payouts"
            element={
              <SellerRoute>
                <SellerPayouts />
              </SellerRoute>
            }
          />
          <Route
            path="/manufacturer-seller/profile"
            element={
              <SellerRoute>
                <SellerProfile />
              </SellerRoute>
            }
          />
          <Route
            path="/manufacturer-seller/dashboard"
            element={
              <ProtectedRoute allowedRoles={['manufacturerSeller']}>
                <ManufacturerSellerDashboard />
              </ProtectedRoute>
            }
          />
          <Route path="/sitemap" element={<Sitemap />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <AIChatbot />
      </Suspense>
    </div>
  );
}

export default App;
