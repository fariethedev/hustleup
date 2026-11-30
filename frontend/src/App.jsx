import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import CartDrawer from './components/CartDrawer';
import BankConnection from './components/BankConnection';
import Home from './pages/Home';
import Explore from './pages/Explore';
import ExploreListings from './pages/ExploreListings';
import ExploreShops from './pages/ExploreShops';
import ExploreCreators from './pages/ExploreCreators';
import ListingDetail from './pages/ListingDetail';
import CreateListing from './pages/CreateListing';
import Login from './pages/Login';
import Register from './pages/Register';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import VerifyEmail from './pages/VerifyEmail';
import VerifyCode from './pages/VerifyCode';
import Terms from './pages/Terms';
import Privacy from './pages/Privacy';
import Dashboard from './pages/Dashboard';
import Settings from './pages/Settings';
import Onboarding from './pages/Onboarding';
import Messages from './pages/Messages';
import Profile from './pages/Profile';
import Feed from './pages/Feed';
import Dating from './pages/Dating';
import DirectMessages from './pages/DirectMessages';
import Jobs from './pages/Jobs';
import News from './pages/News';
import PublisherApply from './pages/PublisherApply';
import Admin from './pages/Admin';
import NotificationDetail from './pages/NotificationDetail';
import Swaps from './pages/Swaps';
import Leaderboard from './pages/Leaderboard';
import ShopDetail from './pages/ShopDetail';
import ShopNegotiation from './pages/ShopNegotiation';
import ShopCheckout from './pages/ShopCheckout';
import ShopProduct from './pages/ShopProduct';
import ShopConfirmation from './pages/ShopConfirmation';
import Checkout from './pages/Checkout';
import CheckoutConfirmation from './pages/CheckoutConfirmation';
import Tickets from './pages/Tickets';
import TicketDetail from './pages/TicketDetail';
import EventDoor from './pages/EventDoor';
import PaymentSuccess from './pages/PaymentSuccess';
import PaymentCancelled from './pages/PaymentCancelled';
import { selectIsAuthenticated, selectUser } from './store/authSlice';
import { landingRoute } from './utils/landing';
import { ToastProvider } from './context/ToastContext';
import { ThemeProvider } from './context/ThemeContext';
import ErrorBoundary from './components/ErrorBoundary';
import CrispChat from './components/CrispChat';
import BookingAlertListener from './components/BookingAlertListener';
import VerifyEmailPrompt from './components/VerifyEmailPrompt';

import ScrollToTop from './components/ScrollToTop';
import BrandLoader from './components/BrandLoader';

const NO_FOOTER_PATHS = ['/dm', '/login', '/register'];

export default function App() {
  const location = useLocation();
  const [booting, setBooting] = useState(true);
  const noFooter = NO_FOOTER_PATHS.some((p) => location.pathname.startsWith(p));

  useEffect(() => {
    const timer = window.setTimeout(() => setBooting(false), 700);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <>
    {booting && <div className="brand-boot-screen"><BrandLoader label="Getting HustleSpace ready" /></div>}
    <ThemeProvider>
    <ToastProvider>
      <ScrollToTop />
      <CrispChat />
      <BookingAlertListener />
      <VerifyEmailPrompt />
      <Navbar key={location.pathname} />
      <CartDrawer />
      <main className={`flex-1 ${location.pathname === '/' ? 'pt-0 pb-0' : noFooter ? 'pt-14 md:pt-16 pb-0' : 'pt-14 md:pt-16 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0'}`}>
        <Routes>
          <Route path="/" element={<Home />} />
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

          <Route element={<ProtectedRoute />}>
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
      </main>
      {!noFooter && <Footer />}
    </ToastProvider>
    </ThemeProvider>
    </>
  );
}

function GuestOnlyRoute() {
  const isAuthenticated = useSelector(selectIsAuthenticated);
  const user = useSelector(selectUser);

  if (!isAuthenticated) return <Outlet />;
  // Same destination as a fresh sign-in — an already signed-in visitor opening /login
  // should land where logging in would have put them, admins on the console included.
  // This used to be a hardcoded /feed, which is how the two rules drifted apart.
  return <Navigate to={landingRoute(user)} replace />;
}

function ProtectedRoute() {
  const isAuthenticated = useSelector(selectIsAuthenticated);
  const location = useLocation();

  if (!isAuthenticated) {
    return <Navigate to="/register" replace state={{ from: location.pathname + location.search + location.hash }} />;
  }

  return <Outlet />;
}
