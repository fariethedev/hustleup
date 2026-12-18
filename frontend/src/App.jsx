import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { lazy, Suspense } from 'react';
import { useSelector } from 'react-redux';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import CartDrawer from './components/CartDrawer';
import Home from './pages/Home';
import { selectIsAuthenticated, selectUser } from './store/authSlice';
import { landingRoute } from './utils/landing';
import StaffInvite from './pages/StaffInvite';
import { STAFF_PORTAL, staffDestination } from './utils/staffPortal';
import { ToastProvider } from './context/ToastContext';
import { ThemeProvider } from './context/ThemeContext';
import ErrorBoundary from './components/ErrorBoundary';
import CrispChat from './components/CrispChat';
import BookingAlertListener from './components/BookingAlertListener';
import VerifyEmailPrompt from './components/VerifyEmailPrompt';

import ScrollToTop from './components/ScrollToTop';
import BrandLoader from './components/BrandLoader';

const BankConnection = lazy(() => import('./components/BankConnection'));
const Explore = lazy(() => import('./pages/Explore'));
const ExploreListings = lazy(() => import('./pages/ExploreListings'));
const ExploreShops = lazy(() => import('./pages/ExploreShops'));
const ExploreCreators = lazy(() => import('./pages/ExploreCreators'));
const ListingDetail = lazy(() => import('./pages/ListingDetail'));
const CreateListing = lazy(() => import('./pages/CreateListing'));
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const VerifyEmail = lazy(() => import('./pages/VerifyEmail'));
const VerifyCode = lazy(() => import('./pages/VerifyCode'));
const Terms = lazy(() => import('./pages/Terms'));
const Privacy = lazy(() => import('./pages/Privacy'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Settings = lazy(() => import('./pages/Settings'));
const Onboarding = lazy(() => import('./pages/Onboarding'));
const Messages = lazy(() => import('./pages/Messages'));
const Profile = lazy(() => import('./pages/Profile'));
const Feed = lazy(() => import('./pages/Feed'));
const Dating = lazy(() => import('./pages/Dating'));
const DirectMessages = lazy(() => import('./pages/DirectMessages'));
const Jobs = lazy(() => import('./pages/Jobs'));
const News = lazy(() => import('./pages/News'));
const PublisherApply = lazy(() => import('./pages/PublisherApply'));
const Admin = lazy(() => import('./pages/Admin'));
const NotificationDetail = lazy(() => import('./pages/NotificationDetail'));
const Swaps = lazy(() => import('./pages/Swaps'));
const Leaderboard = lazy(() => import('./pages/Leaderboard'));
const ShopDetail = lazy(() => import('./pages/ShopDetail'));
const ShopNegotiation = lazy(() => import('./pages/ShopNegotiation'));
const ShopCheckout = lazy(() => import('./pages/ShopCheckout'));
const ShopProduct = lazy(() => import('./pages/ShopProduct'));
const ShopConfirmation = lazy(() => import('./pages/ShopConfirmation'));
const Checkout = lazy(() => import('./pages/Checkout'));
const CheckoutConfirmation = lazy(() => import('./pages/CheckoutConfirmation'));
const Tickets = lazy(() => import('./pages/Tickets'));
const TicketDetail = lazy(() => import('./pages/TicketDetail'));
const EventDoor = lazy(() => import('./pages/EventDoor'));
const PaymentSuccess = lazy(() => import('./pages/PaymentSuccess'));
const PaymentCancelled = lazy(() => import('./pages/PaymentCancelled'));
const Documents = lazy(() => import('./pages/Documents'));
const Team = lazy(() => import('./pages/Team'));

const NO_FOOTER_PATHS = ['/dm', '/login', '/register'];

export default function App() {
  const location = useLocation();
  const staffWorkspace = /^\/team(?:\/|$)/.test(location.pathname) || STAFF_PORTAL;
  const noFooter = staffWorkspace || NO_FOOTER_PATHS.some((p) => location.pathname.startsWith(p));

  return (

    <ThemeProvider>
    <ToastProvider>
      <ScrollToTop />
      {!staffWorkspace && <CrispChat />}
      <BookingAlertListener />
      <VerifyEmailPrompt />
      {!staffWorkspace && <Navbar key={location.pathname} />}
      {!staffWorkspace && <CartDrawer />}
      <main className={`flex-1 ${location.pathname === '/' || staffWorkspace ? 'pt-0 pb-0' : noFooter ? 'pt-14 md:pt-16 pb-0' : 'pt-14 md:pt-16 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0'}`}>
        <ErrorBoundary key={location.pathname}>
        <Suspense fallback={<BrandLoader label="Loading page" />}>
        <Routes>
          <Route path="/team/invite" element={<StaffInvite />} />
          <Route path="/" element={STAFF_PORTAL ? <Navigate to="/team" replace /> : <Home />} />
          <Route element={<GuestOnlyRoute />}>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
          </Route>
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/verify-email" element={<VerifyEmail />} />
          {/* Code-based confirmation used by sign-up; the link flow above still works. */}
          <Route path="/verify-code" element={<VerifyCode />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/privacy" element={<Privacy />} />

          {/* Publicly Browseable */}
          <Route path="/explore" element={<Explore />} />
          {/* Full collections behind each "View all" on the Explore overview. */}
          <Route path="/explore/listings" element={<ExploreListings />} />
          <Route path="/explore/shops" element={<ExploreShops />} />
          <Route path="/explore/creators" element={<ExploreCreators />} />
          <Route path="/listing/:id" element={<ListingDetail />} />
          <Route path="/profile/:id" element={<Profile />} />
          <Route path="/feed" element={<ErrorBoundary><Feed /></ErrorBoundary>} />
          {/* Public on purpose — rankings are social proof, so a logged-out visitor
              needs to be able to see them. */}
          <Route path="/leaderboard" element={<Leaderboard />} />
          <Route path="/documents" element={<Documents />} />

          <Route element={<ProtectedRoute />}>
            <Route path="/team" element={<Team />} />
            <Route path="/shop/:id" element={<ShopDetail />} />
            <Route path="/shop/:id/product/:productId/negotiate" element={<ShopNegotiation />} />
            <Route path="/shop/:id/product/:productId" element={<ShopProduct />} />
            <Route path="/shop/:id/product/:productId/checkout" element={<ShopCheckout />} />
            <Route path="/shop/:id/product/:productId/confirmation" element={<ShopConfirmation />} />
            <Route path="/create" element={<CreateListing />} />
            <Route path="/checkout" element={<Checkout />} />
            <Route path="/checkout/confirmation" element={<CheckoutConfirmation />} />
            {/* Digital event tickets: the holder's wallet and a single scannable ticket,
                plus the organiser-only door scanner for one of their own events. */}
            <Route path="/tickets" element={<Tickets />} />
            <Route path="/tickets/:id" element={<TicketDetail />} />
            <Route path="/events/:listingId/door" element={<EventDoor />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/payouts" element={<BankConnection />} />
            <Route path="/plans" element={<Navigate to="/" replace />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/onboarding" element={<Onboarding />} />
            <Route path="/messages" element={<Messages />} />
            <Route path="/messages/:bookingId" element={<Messages />} />
            <Route path="/dm" element={<DirectMessages />} />
            <Route path="/dm/:partnerId" element={<DirectMessages />} />
            <Route path="/dating" element={<Dating />} />
            <Route path="/jobs" element={<Jobs />} />
            <Route path="/news" element={<News />} />
            {/* Apply to become a verified hiring company or news outlet. */}
            <Route path="/publisher/apply" element={<PublisherApply />} />
            {/* Admin console. The component redirects a non-admin, but the real gate is
                server-side: /api/v1/admin/** requires ROLE_ADMIN. */}
            <Route path="/admin" element={<Admin />} />
            <Route path="/notifications/:id" element={<NotificationDetail />} />
            <Route path="/swaps" element={<Swaps />} />
          </Route>
          {/* Stripe redirects here after Premium checkout. Both routes were missing, so
              the catch-all below silently sent paying customers to the home page. */}
          <Route path="/payment/success" element={<PaymentSuccess />} />
          <Route path="/payment/cancel" element={<PaymentCancelled />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
        </ErrorBoundary>
      </main>
      {!noFooter && <Footer />}
    </ToastProvider>
    </ThemeProvider>
  );
}

function GuestOnlyRoute() {
  const isAuthenticated = useSelector(selectIsAuthenticated);
  const user = useSelector(selectUser);
  const location = useLocation();

  if (!isAuthenticated) return <Outlet />;
  // Same destination as a fresh sign-in — an already signed-in visitor opening /login
  // should land where logging in would have put them, admins on the console included.
  // This used to be a hardcoded /feed, which is how the two rules drifted apart.
  return <Navigate to={staffDestination(location.state?.from) || landingRoute(user)} replace />;
}

function ProtectedRoute() {
  const isAuthenticated = useSelector(selectIsAuthenticated);
  const location = useLocation();

  if (!isAuthenticated) {
    return <Navigate to={staffDestination(location.pathname) ? '/login' : '/register'} replace state={{ from: location.pathname + location.search + location.hash }} />;
  }

  return <Outlet />;
}
