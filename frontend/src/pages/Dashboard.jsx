import BankConnection from '../components/BankConnection';
import OrderJourney from '../components/OrderJourney';
import NavigationGuide from '../components/NavigationGuide';
import { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useSelector } from 'react-redux';
import { selectUser, selectIsAuthenticated } from '../store/authSlice';
import { useSellerAccess } from '../hooks/useSellerAccess';
import SellerUpgrade, { SellerUpgradeButton } from '../components/SellerUpgrade';
import { bookingsApi, listingsApi, notificationsApi, availabilityApi, payoutsApi, ticketsApi, reviewsApi, shopsApi, feedbackApi, claimsApi, dispatchToast } from '../api/client';
import { ClaimActions } from '../components/TrustWidgets';
import { BOOKING_STATUS_MAP, LISTING_TYPES, POLISH_CITIES, formatPrice } from '../utils/constants';
import { bookingRevenue, sellerRevenue } from '../utils/revenue';
import { ChevronDown, Cog, CirclePlus, Archive, ClipboardCheck, CircleCheck, CircleX, MessagesSquare, ListChecks, Boxes, BellDot, ChartLine, CalendarRange, SquarePen, Building2, Eraser, CircleSlash, Building, WalletCards, ShieldPlus, ShieldX, TicketCheck, QrCode, Sparkle, Forklift, Box, Speech, CircleUser, Store, Activity } from 'lucide-react';
import HeroBrief from '../components/HeroBrief';
import ShopManager from '../components/ShopManager';
import ReviewModal from '../components/ReviewModal';
import PlatformFeedbackModal from '../components/PlatformFeedbackModal';
import OrderTracker from '../components/OrderTracker';
import PublishingPanel from '../components/PublishingPanel';
import TrackingUpdateModal from '../components/TrackingUpdateModal';
import DeliverTo from '../components/DeliverTo';
import MyAppointments from '../components/MyAppointments';
import ClaimModal from '../components/ClaimModal';
import SmartImage from '../components/SmartImage';
import { isComplete } from '../utils/shipping';
import ServiceMenuEditor from '../components/ServiceMenuEditor';
import { isServiceType, toEditorRows, writeServices, lowestPrice, completeRows } from '../utils/services';

// Listing categories with bespoke dashboard functionality beyond the standard buy/negotiate flow.
const SERVICE_TYPES = ['HAIR_BEAUTY', 'SKILL'];

export default function Dashboard() {
  const user = useSelector(selectUser);
  const isAuthenticated = useSelector(selectIsAuthenticated);
  // The server's rule, not the account's role: a subscriber gets the selling tabs, and a
  // grandfathered SELLER keeps them. Gating on the role alone hid Listings, Shop, Sales,
  // Availability and Payouts from everyone who had paid for exactly those things.
  const { canSell: isSeller, loading: checkingAccess } = useSellerAccess();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Deep-linkable tab. Stripe returns a buyer here after a storefront purchase with
  // ?tab=orders, so the first thing they see is the order they just paid for rather than a
  // dashboard they have to go looking through.
  // Shop orders used to have their own tab; old ?tab=orders links (Stripe's return URL, the
  // guide) now land on the one Orders list that holds both kinds.
  const requestedTab = searchParams.get('tab') || 'bookings';
  const tab = requestedTab === 'orders' ? 'bookings' : requestedTab;
  const setTab = (next) => setSearchParams((previous) => {
    const params = new URLSearchParams(previous);
    params.set('tab', next);
    return params;
  }, { replace: true });
  const [bookings, setBookings] = useState([]);
  const [claims, setClaims] = useState([]);
  const [claimsError, setClaimsError] = useState(false);
  const [receivingOrderId, setReceivingOrderId] = useState(null);
  const [listings, setListings] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [slots, setSlots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editingListing, setEditingListing] = useState(null); // listing being price-edited, or null

  /**
   * Which slice of the bookings list is on screen.
   *
   * The dashboard counted pending sales correctly and the tiles linked here, but the list
   * underneath showed every booking the account has ever touched — bought and sold, every
   * status, one flat run. So "Needs reply: 3" led to forty rows with nothing marking the
   * three. The count was the only part that worked.
   */
  const bookingView = searchParams.get('view') || 'all';
  const setBookingView = (view) => setSearchParams(previous => {
    const next = new URLSearchParams(previous);
    next.set('tab', 'bookings'); next.set('view', view);
    return next;
  }, { replace: true });
  /** Set when the orders call itself failed, so an empty page can say why. */
  const [loadError, setLoadError] = useState('');
  const [payoutStatus, setPayoutStatus] = useState(null); // { connected, payoutsEnabled, chargesEnabled, detailsSubmitted }
  const [payingBookingId, setPayingBookingId] = useState(null);
  const [counteringId, setCounteringId] = useState(null); // booking currently showing its counter-price input, or null
  const [counterValue, setCounterValue] = useState('');
  const [counterBusy, setCounterBusy] = useState(false);
  const [tickets, setTickets] = useState([]); // digital event tickets the user holds
  // Booking whose review dialog is open — either the seller completing it, or a buyer
  // clearing a review they still owe.
  const [reviewing, setReviewing] = useState(null);

  /**
   * Whether the outstanding-ratings prompts are expanded.
   *
   * Remembered, because someone who collapsed them yesterday did not mean "just this once".
   * Read through a try/catch: a browser with site data blocked throws on access rather than
   * returning null, and the dashboard should not fail to render over a panel preference.
   */
  const [ratingsOpen, setRatingsOpen] = useState(() => {
    try { return localStorage.getItem('hustleup_dash_ratings') !== 'closed'; }
    catch { return true; }
  });

  const toggleRatingsOpen = () => {
    setRatingsOpen((prev) => {
      const next = !prev;
      try { localStorage.setItem('hustleup_dash_ratings', next ? 'open' : 'closed'); }
      catch { /* preference only — not worth failing over */ }
      return next;
    });
  };
  // The booking a seller has just completed, while we ask them how the platform is doing.
  const [feedbackFor, setFeedbackFor] = useState(null);
  const [shopOrders, setShopOrders] = useState([]);   // storefront purchases the user made
  const [shopSales, setShopSales] = useState([]);     // storefront orders placed with their shop
  // The order whose delivery-update dialog is open: { order, title, kind: 'booking' | 'shop' }.
  const [tracking, setTracking] = useState(null);
  // The order a buyer is reporting a problem with, or null. Holds the whole descriptor
  // rather than an id, because the dialog names the order back to them.
  const [claiming, setClaiming] = useState(null);
  // Whether the selling pitch is expanded to its full panel. Collapsed by default: this is
  // an offer on someone else's dashboard, not the thing they came here to do.
  const [showUpgrade, setShowUpgrade] = useState(false);

  const hasServiceListing = listings.some((l) => SERVICE_TYPES.includes(l.listingType));
  const hasEventListing = listings.some((l) => l.listingType === 'EVENT');
  const eventListings = listings.filter((l) => l.listingType === 'EVENT');

  // Held until the selling question is answered, because `loadData` branches on it: firing
  // on mount would run the whole load as a non-seller and never fetch a subscriber's
  // listings, payouts or shop sales, since nothing re-runs it when the answer arrives.
  useEffect(() => {
    if (!isAuthenticated) { navigate('/login'); return; }
    if (checkingAccess) return;
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, navigate, isSeller, checkingAccess]);

  // Stripe sends the buyer back here after paying for a single booking. The webhook is the
  // authority on payment, but it is not something this page can wait for — locally it never
  // arrives at all — so the order would still read "awaiting payment" with a Pay now button
  // in front of someone who has just paid. Verify the session, then reload.
  useEffect(() => {
    const sessionId = searchParams.get('session_id');
    if (!isAuthenticated || searchParams.get('payment') !== 'success' || !sessionId) return;
    let cancelled = false;
    bookingsApi.confirmPayment(sessionId)
      .then(() => { if (!cancelled) { dispatchToast('Payment confirmed', 'success'); loadData(); } })
      .catch(() => { if (!cancelled) dispatchToast('Paid, but we could not confirm it yet — it will update shortly', 'error'); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, searchParams]);

  const loadData = async () => {
    setLoading(true);
    claimsApi.mine().then(r => { setClaims(r.data || []); setClaimsError(false); }).catch(() => setClaimsError(true));

    // allSettled, not all.
    //
    // These two were awaited together with Promise.all, which rejects as soon as either does
    // — so a notification service having a bad moment meant setBookings never ran and the
    // dashboard rendered completely empty. The old catch then swallowed it, so there was not
    // even an error to explain the blank page: every order you had was simply gone from view
    // because something unrelated to orders had failed.
    const [bookRes, notifRes] = await Promise.allSettled([
      bookingsApi.my(),
      notificationsApi.getAll(),
    ]);
    if (bookRes.status === 'fulfilled') setBookings(bookRes.value.data || []);
    if (notifRes.status === 'fulfilled') setNotifications(notifRes.value.data || []);

    // Surfaced rather than swallowed. A dashboard with no orders on it looks identical to a
    // dashboard whose orders failed to load, and only one of those is worth retrying.
    setLoadError(bookRes.status === 'rejected'
      ? (bookRes.reason?.response?.data?.error || 'Could not load your orders — pull to refresh or try again.')
      : '');

    // Non-blocking: someone who's never booked an event just gets an empty wallet.
    ticketsApi.my().then((r) => setTickets(r.data)).catch(() => setTickets([]));
    // Same treatment for storefront orders — a buyer who has never bought from a shop
    // simply has none, which is not an error worth failing the whole dashboard over.
    shopsApi.myOrders().then((r) => setShopOrders(r.data || [])).catch(() => setShopOrders([]));

    if (isSeller) {
      // Each of these stands alone. listingsApi.my() was awaited here, so when it failed —
      // a lapsed subscription answers 403 — everything after it was skipped, including the
      // received orders that are the seller's actual to-do list.
      listingsApi.my()
        .then((r) => {
          setListings(r.data || []);
          if ((r.data || []).some((l) => SERVICE_TYPES.includes(l.listingType))) {
            availabilityApi.my().then((a) => setSlots(a.data)).catch(() => setSlots([]));
          }
        })
        .catch(() => setListings([]));
      payoutsApi.status().then((r) => setPayoutStatus(r.data)).catch(() => setPayoutStatus(null));
      shopsApi.receivedOrders().then((r) => setShopSales(r.data || [])).catch(() => setShopSales([]));
    }

    setLoading(false);
  };


  const handlePayNow = async (bookingId) => {
    setPayingBookingId(bookingId);
    try {
      const res = await bookingsApi.checkoutSession(bookingId);
      window.location.href = res.data.url;
    } catch (e) {
      dispatchToast(e.response?.data?.error || 'Could not start payment', 'error');
      setPayingBookingId(null);
    }
  };

  /**
   * Saves a delivery update. The caller picks the endpoint by order kind — bookings and
   * storefront orders are different entities but take an identical update body, which is
   * what lets one dialog drive both.
   */
  const submitTracking = (update) => (
    tracking.kind === 'booking'
      ? bookingsApi.updateFulfilment(tracking.order.id, update)
      : shopsApi.updateFulfilment(tracking.order.id, update)
  );

  /**
   * Folds the server's version of the updated order back into state rather than reloading
   * the dashboard: the response already carries the new fulfilment, and a full reload would
   * throw away the tab and scroll position a seller was working a queue from.
   */
  const applyTracked = (updated) => {
    if (!updated) return;
    const swap = (list) => list.map((o) => (o.id === updated.id ? { ...o, ...updated, role: o.role } : o));
    if (tracking?.kind === 'booking') setBookings(swap);
    else setShopSales(swap);
  };

  const handleBookingAction = async (id, action) => {
    try {
      if (action === 'accept') await bookingsApi.accept(id, bookings.find(b => b.id === id)?.version);
      else if (action === 'cancel') await bookingsApi.cancel(id, 'Cancelled by user');
      else if (action === 'received') await bookingsApi.confirmReceipt(id);
      // 'complete' no longer routes through here — it opens the review dialog first.
      loadData();
    } catch (err) {
      dispatchToast(err.response?.data?.error || err.response?.data?.message || 'Action failed', 'error');
    }
  };

  const submitCounter = async (id) => {
    const price = parseFloat(counterValue);
    if (!price || price <= 0) return;
    setCounterBusy(true);
    try {
      await bookingsApi.counterOffer(id, price, bookings.find(b => b.id === id)?.version);
      setCounteringId(null);
      setCounterValue('');
      loadData();
    } catch (err) {
      dispatchToast(err.response?.data?.error || 'Could not send counter-offer', 'error');
    } finally {
      setCounterBusy(false);
    }
  };

  const markNotifRead = async (id) => {
    await notificationsApi.markRead(id).catch(() => {});
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };

  // A sale counts from the moment it is paid, not only once the buyer confirms it arrived.
  const salesBookings = bookings.filter((b) => b.role === 'seller' && bookingRevenue(b));
  // Completed transactions this user still owes a review on -- as the BUYER only.
  //
  // Sellers are no longer nagged to rate buyers. That rating went almost nowhere: what a
  // shop card, the leaderboard and a storefront average all read is the buyer's review of
  // the seller. Prompting for the other direction filled the seller's dashboard with a
  // chore that produced nothing anyone looks at. Sellers get asked about the platform when
  // a sale completes instead.
  const awaitingReview = bookings.filter(
    (b) => b.status === 'COMPLETED' && b.reviewedByMe === false && b.role !== 'seller');
  const revenue = sellerRevenue(salesBookings, shopSales);
  const sumText = (byCurrency) => {
    const parts = Object.entries(byCurrency);
    return parts.length ? parts.map(([cur, v]) => formatPrice(v, cur)).join(' · ') : formatPrice(0, 'PLN');
  };
  const revenueText = sumText(revenue.total);
  const heldText = Object.keys(revenue.held).length ? sumText(revenue.held) : null;

  // Storefront orders still owing somebody something. Counts work outstanding rather than
  // orders in total: an order the buyer already has needs nothing from either side, and
  // counting it would leave the tab badge permanently lit.
  const openShopOrders = [...shopOrders, ...shopSales]
    .filter((o) => o.status === 'PAID' && !isComplete(o.fulfilment?.fulfilmentStatus)).length;

  /**
   * The bookings actually shown, for the view selected.
   *
   * "Needs reply" is INQUIRED and NEGOTIATING together: a counter-offer is every bit as much
   * the seller's turn as a first enquiry, and splitting them would leave the negotiating ones
   * in a bucket nobody opens.
   */
  /**
   * Every order in one list: marketplace bookings and storefront orders, bought and sold,
   * newest first. They used to sit in two tabs, so a seller fulfilling orders had to check
   * both and could not tell at a glance which list a sale was in.
   */
  const shopSaleToFulfil = (o) => o.status === 'PAID' && !isComplete(o.fulfilment?.fulfilmentStatus);
  const orderEntries = [
    ...bookings.map((b) => ({ kind: 'booking', order: b, selling: b.role === 'seller' })),
    ...shopSales.map((o) => ({ kind: 'shop', order: o, selling: true })),
    ...shopOrders.map((o) => ({ kind: 'shop', order: o, selling: false })),
  ].sort((a, b) => (Date.parse(b.order.createdAt) || 0) - (Date.parse(a.order.createdAt) || 0));

  const inView = (entry, view) => {
    const { kind, order: b, selling } = entry;
    if (view === 'needsReply') return kind === 'booking' && selling && ['INQUIRED', 'NEGOTIATING'].includes(b.status) && (b.lastOfferBy || (b.status === 'NEGOTIATING' ? b.sellerId : b.buyerId)) !== user?.id;
    if (view === 'inProgress') return selling && (kind === 'booking' ? b.status === 'BOOKED' : shopSaleToFulfil(b));
    if (view === 'selling') return selling;
    if (view === 'buying') return !selling;
    return true;
  };
  const viewedOrders = orderEntries.filter((e) => inView(e, bookingView));
  const countIn = (view) => orderEntries.filter((e) => inView(e, view)).length;

  /** Requests from buyers a seller has not yet accepted or declined — their real to-do list. */
  const pendingRequests = bookings.filter((b) => b.role === 'seller' && ['INQUIRED', 'NEGOTIATING'].includes(b.status) && (b.lastOfferBy || (b.status === 'NEGOTIATING' ? b.sellerId : b.buyerId)) !== user?.id);
  /** Sold and paid for, but not yet delivered and marked complete. */
  const inProgress = [
    ...bookings.filter((b) => b.role === 'seller' && b.status === 'BOOKED'),
    ...shopSales.filter(shopSaleToFulfil),
  ];

  /**
   * Tabs, grouped rather than presented as one flat row.
   *
   * A seller with events and services saw nine equally-weighted tabs in a single centered
   * line, with their own storefront sitting between "Door" and "Sales" and the buyer-side
   * tabs mixed in among them. Splitting by who the tab is for gives the row a shape: what
   * you sell, what you bought, and your account.
   */
  const tabGroups = [
    ...(isSeller ? [{
      key: 'selling',
      label: 'Selling',
      tabs: [
        { id: 'listings', label: 'Listings', icon: ClipboardCheck, count: listings.length },
        { id: 'shop', label: 'Shop', icon: Building2, count: 0 },
        { id: 'sales', label: 'Sales', icon: ChartLine, count: salesBookings.length },
        ...(hasServiceListing ? [{ id: 'availability', label: 'Availability', icon: CalendarRange, count: slots.length }] : []),
        ...(hasEventListing ? [{ id: 'door', label: 'Door', icon: QrCode, count: eventListings.length }] : []),
      ],
    }] : []),
    {
      key: 'activity',
      label: isSeller ? 'Orders' : 'Your activity',
      tabs: [
        // Bookings and storefront orders together: one place to fulfil and track everything.
        { id: 'bookings', label: 'Orders', icon: ListChecks, count: orderEntries.length },
        // Only surfaced once there's something in the wallet — an empty tab is noise.
        ...(tickets.length > 0 ? [{ id: 'tickets', label: 'Tickets', icon: TicketCheck, count: tickets.filter((t) => t.status === 'VALID').length }] : []),
      ],
    },
    {
      key: 'publishing',
      label: 'Publishing',
      // Always shown, to everyone. Someone who has not been approved yet still needs to
      // find out that publishing exists and how to apply — hiding the tab until they are
      // approved would mean the only people who can see the route are the ones who no
      // longer need it.
      tabs: [
        { id: 'publishing', label: 'News & Jobs', icon: Speech, count: 0 },
      ],
    },
    {
      key: 'account',
      label: 'Account',
      tabs: [
        { id: 'payouts', label: 'Payments', icon: Building, count: 0 },
        { id: 'notifications', label: 'Alerts', icon: BellDot, count: notifications.filter((n) => !n.read).length },
      ],
    },
  ];

  const firstName = user?.fullName?.trim()?.split(/\s+/)[0] || user?.username || 'there';
  const openTasks = pendingRequests.length + awaitingReview.length + openShopOrders;
  const reviewActivity = () => {
    const next = pendingRequests.length ? 'bookings' : openShopOrders ? 'orders' : 'bookings';
    const view = pendingRequests.length ? 'needsReply' : 'all';
    setSearchParams({ tab: next, view });
    requestAnimationFrame(() => document.getElementById('dashboard-activity')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  return (
    <div className="min-h-screen text-white">
      <HeroBrief title="Dashboard" />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 pb-14">
        <motion.div initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }}>
          <div className={tab === 'shop' ? 'hidden' : ''}>
          <section className="relative overflow-hidden rounded-[28px] border border-white/10 bg-[#0B0B0B] mb-6 shadow-[0_24px_70px_rgba(0,0,0,0.35)]">
            <div className="absolute -right-24 -top-24 w-72 h-72 rounded-full bg-[#CDFF00]/10 blur-3xl pointer-events-none" />
            <div className="absolute -left-20 bottom-0 w-56 h-32 rounded-full bg-[#FF00FF]/[0.08] blur-3xl pointer-events-none" />
            <div className="relative grid lg:grid-cols-[1.35fr_0.65fr] gap-6 p-5 sm:p-7">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[9px] font-black tracking-[0.24em] text-[#CDFF00] uppercase">
                  <Activity className="w-3.5 h-3.5" /> Your workspace
                </div>
                <h1 className="mt-3 text-3xl sm:text-4xl font-black tracking-[-0.06em] text-white">
                  Good to see you, <span className="text-[#CDFF00]">{firstName}</span>.
                </h1>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-gray-400">
                  {isSeller
                    ? openTasks > 0
                      ? `${openTasks} ${openTasks === 1 ? 'thing needs' : 'things need'} your attention today.`
                      : 'Your selling workspace is clear. Keep the momentum going.'
                    : 'Track your bookings, orders and saved momentum from one place.'}
                </p>
                <div className="flex flex-wrap gap-2.5 mt-5">
                  {isSeller ? (
                    <>
                      <Link to="/create" className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#CDFF00] text-black text-[10px] font-black tracking-widest hover:bg-[#E0FF4D] transition-colors">
                        <CirclePlus className="w-3.5 h-3.5" /> Post a listing
</Link>
                      <button onClick={() => openTasks ? reviewActivity() : setTab('shop')} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] border border-white/10 text-white text-[10px] font-black tracking-widest hover:bg-white/10 transition-colors">
                        {openTasks ? 'Review activity' : 'Edit your shop'}
</button>
                    </>
                  ) : (
                    <Link to="/explore" className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#CDFF00] text-black text-[10px] font-black tracking-widest hover:bg-[#E0FF4D] transition-colors">
                      Explore opportunities
</Link>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-black/35 p-4 sm:p-5 self-end">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[9px] font-black tracking-[0.2em] text-gray-500 uppercase">Today at a glance</p>
                  <span className={`w-2 h-2 rounded-full ${openTasks > 0 ? 'bg-amber-300 shadow-[0_0_10px_rgba(252,211,77,0.8)]' : 'bg-[#CDFF00] shadow-[0_0_10px_rgba(205,255,0,0.8)]'}`} />
                </div>
                <div className="grid grid-cols-3 gap-2 mt-5">
                  <div><p className="text-2xl font-black text-white">{bookings.length}</p><p className="mt-1 text-[9px] font-bold tracking-wider text-gray-500">Bookings</p></div>
                  <div><p className="text-2xl font-black text-white">{shopOrders.length + shopSales.length}</p><p className="mt-1 text-[9px] font-bold tracking-wider text-gray-500">Shop orders</p></div>
                  <div><p className={`text-2xl font-black ${openTasks > 0 ? 'text-amber-300' : 'text-[#CDFF00]'}`}>{openTasks}</p><p className="mt-1 text-[9px] font-bold tracking-wider text-gray-500">To do</p></div>
                </div>
                <div className="mt-5 pt-3 border-t border-white/10 flex items-center justify-between gap-3 text-[10px]">
                  <span className="text-gray-500">Workspace status</span>
                  <span className={openTasks > 0 ? 'text-amber-300 font-bold' : 'text-[#CDFF00] font-bold'}>{openTasks > 0 ? 'Needs attention' : 'All clear'}</span>
                </div>
              </div>
            </div>
          </section>

          {/* Seller summary. Revenue was only visible after opening the Sales tab, and the
              two numbers that actually need acting on — unanswered requests, and whether
              payouts are even set up — were not shown anywhere. A dashboard should answer
              "what needs me?" before it offers navigation. */}
          {/* The way into selling, for accounts that cannot yet. Held back until the
              subscription lookup has answered, so it never appears for a second in front of
              a seller who is already paying for the tabs it is offering to unlock. */}
          {!isSeller && !checkingAccess && (
            <div className="mb-5">
              {showUpgrade ? (
                <div className="flex justify-center">
                  <SellerUpgrade onCancel={() => setShowUpgrade(false)} cancelLabel="Maybe later" />
                </div>
              ) : (
                <div className="rounded-2xl border border-[#CDFF00]/25 bg-[#CDFF00]/[0.06] p-4 flex items-center gap-3 flex-wrap">
                  <div className="w-10 h-10 rounded-xl bg-[#CDFF00] flex items-center justify-center shrink-0">
                    <Store className="w-5 h-5 text-black" strokeWidth={2.5} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-black text-white leading-tight">Want to sell on HustleSpace?</p>
                    <p className="text-[11px] text-gray-400 mt-0.5 leading-relaxed">
                      Premium turns this account into a shop — list items, take bookings and get paid out.
                    </p>
                  </div>
                  <SellerUpgradeButton onClick={() => setShowUpgrade(true)} label="See plans" />
                </div>
              )}
            </div>
          )}

          {/* Admins only landed on the console straight after logging in, with no way back
              to it later. The server still enforces ROLE_ADMIN on every admin call. */}
          {user?.role === 'ADMIN' && (
            <Link to="/admin" className="mb-4 flex items-center gap-3 rounded-2xl border border-[#CDFF00]/30 bg-[#CDFF00]/[0.08] px-4 py-3 hover:bg-[#CDFF00]/15 transition-colors">
              <ShieldPlus className="w-5 h-5 text-[#CDFF00] shrink-0" aria-hidden />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-bold text-white">Admin console</span>
                <span className="block text-xs text-gray-400">Verifications, orders, users and moderation</span>
              </span>
              <span className="text-sm font-semibold text-[#CDFF00]">Open →</span>
            </Link>
          )}

          {isSeller && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
              <button onClick={() => setTab('sales')} className="text-left rounded-2xl border border-[#CDFF00]/25 bg-gradient-to-br from-[#CDFF00]/[0.12] to-transparent p-4 hover:bg-[#CDFF00]/10 transition-colors">
                <p className="text-[9px] font-black tracking-[0.18em] text-[#CDFF00]/70">Revenue</p>
                <p className="text-lg font-black text-[#CDFF00] mt-0.5 truncate">{revenueText}</p>
                {heldText && <p className="text-[11px] text-gray-400 mt-0.5 truncate">{heldText} held until buyers confirm</p>}
</button>
              <button onClick={() => { setBookingView('needsReply'); setTab('bookings'); }} className={`text-left rounded-2xl border p-4 transition-colors ${
                pendingRequests.length > 0
                  ? 'border-amber-400/40 bg-amber-400/10 hover:bg-amber-400/15'
                  : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
              }`}>
                <p className={`text-[9px] font-black tracking-[0.18em] ${pendingRequests.length > 0 ? 'text-amber-300/80' : 'text-gray-500'}`}>Needs reply</p>
                <p className={`text-lg font-black mt-0.5 ${pendingRequests.length > 0 ? 'text-amber-300' : 'text-white'}`}>{pendingRequests.length}</p>
</button>
              <button onClick={() => { setBookingView('inProgress'); setTab('bookings'); }} className="text-left rounded-2xl border border-white/10 bg-white/[0.03] p-4 hover:bg-white/[0.06] transition-colors">
                <p className="text-[9px] font-black tracking-[0.18em] text-gray-500">In progress</p>
                <p className="text-lg font-black text-white mt-0.5">{inProgress.length}</p>
</button>
              <button onClick={() => setTab('payouts')} className={`text-left rounded-2xl border p-4 transition-colors ${
                payoutStatus?.payoutsEnabled
                  ? 'border-emerald-400/30 bg-emerald-400/[0.07] hover:bg-emerald-400/10'
                  : 'border-red-400/40 bg-red-400/10 hover:bg-red-400/15'
              }`}>
                <p className={`text-[9px] font-black tracking-[0.18em] ${payoutStatus?.payoutsEnabled ? 'text-emerald-300/80' : 'text-red-300/80'}`}>Payouts</p>
                <p className={`text-sm font-black mt-1 ${payoutStatus?.payoutsEnabled ? 'text-emerald-300' : 'text-red-300'}`}>
                  {payoutStatus?.payoutsEnabled ? 'Active' : payoutStatus?.connected ? 'Finish setup' : 'Not set up'}
                </p>
</button>
            </div>
          )}
          </div>
          {/* Control row: tabs grouped by who they serve, plus actions.
              A seller can have Bookings/Tickets/Door/Listings/Sales/Availability/Payouts/
              Alerts tabs plus Post New and Settings all at once — flex-wrap with no scroll
              turned that into several ragged, centred rows of tiny pills on a phone. Below
              `sm` it is now a single swipeable strip instead (justify-start, not centre: the
              two don't mix with overflow-x-auto — a centred row that overflows clips its own
              start with no way to scroll back to it). `sm:` and up is the original layout,
              unchanged. */}
          {/* Tabs, grouped: each group's label sits above its buttons, every button is the
              same height, everything is left-aligned, and Post new sits at the far end.
              On phones the groups scroll sideways in one line. */}
          <div className="mb-6 pb-4 border-b border-white/10 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex items-end gap-5 overflow-x-auto overscroll-x-contain scrollbar-hide -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap sm:overflow-visible">
              {tabGroups.filter((g) => g.tabs.length > 0).map((group) => (
                <div key={group.key} className="flex flex-col gap-1.5 shrink-0">
                  <span className="text-[11px] font-semibold text-gray-500 pl-0.5">{group.label}</span>
                  <div className="flex items-center gap-2">
                    {group.tabs.map((t) => {
                      const Icon = t.icon;
                      const isActive = tab === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setTab(t.id)}
                          aria-pressed={isActive}
                          className={`shrink-0 whitespace-nowrap inline-flex items-center gap-2 h-10 px-3.5 rounded-xl text-[13px] font-semibold border transition-colors ${
                            isActive
                              ? 'bg-[#CDFF00] text-black border-[#CDFF00]'
                              : 'bg-white/[0.04] border-white/10 text-gray-300 hover:text-white hover:border-white/25'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          {t.label}
                          {t.count > 0 && (
                            <span className={`inline-flex items-center justify-center h-5 min-w-[20px] px-1.5 rounded-md text-[11px] font-bold ${
                              isActive ? 'bg-black/80 text-[#CDFF00]' : 'bg-white/10 text-gray-200'
                            }`}>
                              {t.count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            {isSeller && (
              <Link to="/create" className="shrink-0 self-start lg:self-auto inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#CDFF00] text-black text-[13px] font-semibold hover:brightness-105 transition">
                <CirclePlus className="w-4 h-4" /> Post new
              </Link>
            )}
          </div>

          {/* Points at the Shop tab rather than onboarding — that's where a storefront is
              actually created and edited now. */}
          {/* Outstanding reviews sit above everything else: a rating is only useful if it is
              actually left, and a completed transaction is the moment someone can give one.
              That is also why they can be collapsed rather than dismissed — three cards at the
              top of every visit is a lot to scroll past, but a prompt you can permanently kill
              is one nobody ever acts on. Collapsed it keeps the count, so what is waiting stays
              visible and the reminder survives. */}
          {awaitingReview.length > 0 && (
            <div className="mb-5 space-y-2">
              <button
                onClick={toggleRatingsOpen}
                aria-expanded={ratingsOpen}
                className="w-full flex items-center justify-between gap-3 px-1 text-left group"
              >
                <span className="text-[10px] font-black tracking-widest text-[#CDFF00]">
                  {awaitingReview.length} {awaitingReview.length === 1 ? 'rating' : 'ratings'} to leave
</span>
                <ChevronDown
                  className={`w-4 h-4 text-gray-500 group-hover:text-white transition-all ${
                    ratingsOpen ? '' : '-rotate-90'
                  }`}
                />
</button>

              {ratingsOpen && awaitingReview.slice(0, 3).map((b) => (
                <button
                  key={b.id}
                  onClick={() => setReviewing({ booking: b, mode: 'review' })}
                  className="w-full flex items-center justify-between gap-3 px-5 py-3.5 rounded-2xl bg-[#CDFF00]/5 border border-[#CDFF00]/30 hover:border-[#CDFF00]/60 transition-all group text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-[#CDFF00]/15 flex items-center justify-center shrink-0">
                      <Sparkle className="w-4.5 h-4.5 text-[#CDFF00]" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white truncate">
                        How was {b.role === 'seller' ? b.buyerName : b.sellerName}?
                      </p>
                      <p className="text-xs text-gray-500 truncate">{b.listingTitle}</p>
                    </div>
                  </div>
                  <span className="text-[9px] font-black tracking-widest text-[#CDFF00] group-hover:translate-x-0.5 transition-transform shrink-0">
                    Rate →
</span>
</button>
              ))}
            </div>
          )}

          {isSeller && tab !== 'shop' && (
            <button
              onClick={() => setTab('shop')}
              className="w-full flex items-center justify-between gap-3 px-5 py-3.5 rounded-2xl bg-[#CDFF00]/5 border border-[#CDFF00]/30 hover:border-[#CDFF00]/60 transition-all mb-5 group text-left"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-[#CDFF00]/15 flex items-center justify-center shrink-0">
                  <Building2 className="w-4.5 h-4.5 text-[#CDFF00]" />
                </div>
                <div>
                  <p className="text-sm font-bold text-white">Your shop</p>
                  <p className="text-xs text-gray-500">Name, banner, colour, city and products — all editable by you</p>
                </div>
              </div>
              <span className="text-[9px] font-black tracking-widest text-[#CDFF00] group-hover:translate-x-0.5 transition-transform shrink-0">Manage →</span>
</button>
          )}

          {loading ? (
            <div className="space-y-2.5">
              {[...Array(3)].map((_, i) => (
                <div key={i} className="glass rounded-2xl p-4 animate-pulse border border-white/5">
                  <div className="h-4 bg-surface-50 rounded w-1/3 mb-2" />
                  <div className="h-3 bg-surface-50 rounded w-1/2" />
                </div>
              ))}
            </div>
          ) : (
            <>
              <div id="dashboard-activity" className="scroll-mt-24" tabIndex={-1}><NavigationGuide /></div>
              {claimsError && <p role="alert" className="my-3 text-sm text-red-400">Problem reports could not be loaded. <button className="underline" onClick={loadData}>Retry</button></p>}
              {/* Bookings Tab */}
              {tab === 'bookings' && (
                <div className="space-y-2.5">
                  <header className="py-5"><p className="text-xs uppercase tracking-widest text-gray-400">Your order centre</p><h2 className="text-3xl font-bold mt-2">From purchase to received.</h2><p className="text-sm text-gray-400 mt-3 max-w-xl">Marketplace and shop orders, bought and sold, in one list. Sellers update delivery here; delivery updates alone do not release payouts.</p></header>
                  <MyAppointments />
                  {loadError && (
                    <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-red-500/10 border border-red-500/30">
                      <p className="text-xs text-red-300 font-medium">{loadError}</p>
                      <button
                        onClick={loadData}
                        className="shrink-0 px-3 py-1.5 rounded-lg bg-red-500/20 border border-red-500/40 text-red-200 text-[10px] font-black tracking-widest hover:bg-red-500/30 transition-colors"
                      >
                        Retry
</button>
                    </div>
                  )}
                  {/* Visible filters, so the slice a tile selected is named on screen and can
                      be changed without going back. A seller arriving from "Needs reply" would
                      otherwise have no way to tell why the list is short. */}
                  <div className="flex gap-1.5 overflow-x-auto overscroll-x-contain scrollbar-hide pb-1 -mx-1 px-1">
                    {[
                      { id: 'all', label: 'All', n: orderEntries.length },
                      ...(isSeller || shopSales.length ? [
                        { id: 'needsReply', label: 'Needs reply', n: countIn('needsReply') },
                        { id: 'inProgress', label: 'To fulfil', n: countIn('inProgress') },
                        { id: 'selling', label: 'Selling', n: countIn('selling') },
                      ] : []),
                      { id: 'buying', label: 'Buying', n: countIn('buying') },
                    ].map((f) => (
                      <button
                        key={f.id}
                        onClick={() => setBookingView(f.id)}
                        aria-pressed={bookingView === f.id}
                        className={`shrink-0 px-3 py-1.5 rounded-xl text-[10px] font-black tracking-widest transition-colors ${
                          bookingView === f.id
                            ? 'bg-[#CDFF00] text-black'
                            : 'bg-white/5 border border-white/10 text-gray-400 hover:text-white'
                        }`}
                      >
                        {f.label} {f.n > 0 && <span className="tabular-nums opacity-70">{f.n}</span>}
</button>
                    ))}
                  </div>

                  {viewedOrders.length === 0 ? (
                    <EmptyState
                      icon={Archive}
                      title={bookingView === 'all' ? 'No Active Orders' : 'Nothing here'}
                      desc={bookingView === 'all'
                        ? 'Your active purchasing or service bookings will appear here.'
                        : 'Nothing in this view right now — try All to see everything.'}
                    />
                  ) : (
                    viewedOrders.map((entry) => {
                      if (entry.kind === 'shop') {
                        const order = entry.order;
                        const claim = claims.find(c => c.orderType === 'SHOP_ORDER' && c.orderId === order.id);
                        return entry.selling ? (
                          <ShopOrderCard
                            key={`shop-${order.id}`}
                            order={order}
                            claim={claim}
                            // Only a paid order can be sent, so the control appears with the money.
                            onTrack={order.status === 'PAID' || order.status === 'FULFILLED'
                              ? () => setTracking({ order, kind: 'shop', title: order.productName })
                              : null}
                          />
                        ) : (
                          <ShopOrderCard key={`shop-${order.id}`} order={order} forBuyer receiptDisabled={claimsError || receivingOrderId === order.id} claim={claim} onReport={() => setClaiming({ orderType: 'SHOP_ORDER', orderId: order.id, title: order.productName })} onReceive={async () => { if (receivingOrderId) return; if (!confirm('Only confirm after checking your goods. This approves release of the seller payment, subject to open claims and payout checks.')) return; setReceivingOrderId(order.id); try { await shopsApi.confirmReceipt(order.id); await loadData(); } catch (e) { dispatchToast(e.response?.data?.error || e.response?.data?.message || 'Could not confirm receipt', 'error'); } finally { setReceivingOrderId(null); } }} />
                        );
                      }
                      const booking = entry.order;
                      const status = BOOKING_STATUS_MAP[booking.status] || { label: booking.status, color: 'bg-gray-800 text-gray-400' };
                      const isBuyer = user?.id === booking.buyerId;
                      const claim = claims.find(c => c.orderType === 'BOOKING' && c.orderId === booking.id);
                      const canRespond = ['INQUIRED', 'NEGOTIATING'].includes(booking.status) && (booking.lastOfferBy || (booking.status === 'NEGOTIATING' ? booking.sellerId : booking.buyerId)) !== user?.id;

                      return (
                        <article key={`booking-${booking.id}`} aria-label={booking.listingTitle || 'Order'} className="rounded-3xl p-5 sm:p-6 border border-white/15 bg-[var(--surface-card)] shadow-sm">
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1.5">
                              <span className={`px-2 py-0.5 rounded text-[9px] font-black tracking-[0.15em] ${status.color}`}>
                                {status.label}
</span>
                              <span className="text-[9px] font-bold text-gray-600 tracking-widest">
                                {new Date(booking.createdAt).toLocaleDateString()}
</span>
                            </div>

                            <Link to={`/listing/${booking.listingId}`} className="text-xl font-bold text-white hover:text-[#CDFF00] transition-colors tracking-tight block">
                              {booking.listingTitle || 'Project Title'}
</Link>
                            {!!booking.documentName && ['PAID', 'TRANSFERRED'].includes(booking.paymentStatus) && booking.status !== 'CANCELLED' && <Link className="inline-flex min-h-12 items-center underline font-bold" to={`/documents?bookingId=${booking.id}`}>Open shared document</Link>}

                            <div className="flex flex-wrap items-center gap-3 mt-1 text-[9px] font-black tracking-[0.1em] text-gray-500">
                              <span className="flex items-center gap-1">
                                <span className="text-gray-700">{isBuyer ? 'Seller:' : 'Buyer:'}</span>
                                <span className="text-gray-400">{isBuyer ? booking.sellerName : booking.customerName || booking.buyerName}</span>
</span>
                              {booking.agreedPrice && <span className="text-[#CDFF00]">Fee: {formatPrice(booking.agreedPrice, booking.currency)}</span>}
                              {!booking.agreedPrice && booking.status === 'NEGOTIATING' && booking.counterPrice && (
                                <span className="text-[#CDFF00]">
                                  Countered: {formatPrice(booking.counterPrice, booking.currency)}
                                  <span className="text-gray-600 normal-case"> (was {formatPrice(booking.offeredPrice, booking.currency)})</span>
</span>
                              )}
                              {!booking.agreedPrice && booking.status === 'INQUIRED' && booking.offeredPrice && (
                                <span className="text-gray-400">Offered: {formatPrice(booking.offeredPrice, booking.currency)}</span>
                              )}
                              {booking.paymentStatus && booking.paymentStatus !== 'PENDING' && (
                                <span className={booking.paymentStatus === 'TRANSFERRED' || booking.paymentStatus === 'PAID' ? 'text-[#CDFF00]' : 'text-gray-500'}>
                                  Payment: {booking.paymentStatus.replace('_', ' ').toLowerCase()}
</span>
                              )}
                            </div>
                          </div>

                          {/* Actions — wraps rather than overflowing: up to three or four
                              buttons can appear at once (DM + Approve + Counter), and on a
                              phone-width card a non-wrapping row spilled past the edge with no
                              way to reach the hidden ones. */}
                          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                            <Link to={`/dm/${isBuyer ? booking.sellerId : booking.buyerId}`} className="px-3.5 py-2 rounded-lg bg-white/5 border border-white/10 text-white font-black text-[9px] tracking-widest hover:bg-white/10 transition-all flex items-center gap-1.5">
                              <MessagesSquare className="w-3 h-3" /> DM
</Link>

                            {canRespond && (
                              <>
                                <button onClick={() => handleBookingAction(booking.id, 'accept')} className="px-3.5 py-2 rounded-lg bg-[#CDFF00] text-black font-black text-[9px] tracking-widest hover:scale-105 transition-all flex items-center gap-1">
                                  <CircleCheck className="w-3 h-3" /> Approve
</button>
                                <button
                                  onClick={() => { setCounteringId(counteringId === booking.id ? null : booking.id); setCounterValue(''); }}
                                  className="px-3.5 py-2 rounded-lg bg-white/5 border border-white/10 text-white font-black text-[9px] tracking-widest hover:bg-white/10 transition-all flex items-center gap-1"
                                >
                                  <SquarePen className="w-3 h-3" /> Counter
</button>
                              </>
                            )}

                            {booking.status === 'BOOKED' && isBuyer && (!booking.paymentStatus || booking.paymentStatus === 'PENDING') && (
                              <button
                                onClick={() => handlePayNow(booking.id)}
                                disabled={payingBookingId === booking.id}
                                className="px-3.5 py-2 rounded-lg bg-[#CDFF00] text-black font-black text-[9px] tracking-widest hover:scale-105 transition-all flex items-center gap-1 disabled:opacity-60"
                              >
                                <WalletCards className="w-3 h-3" /> {payingBookingId === booking.id ? 'Redirecting…' : 'Pay Now'}
</button>
                            )}

                            {/* The buyer's half of the deal, and the only thing that releases
                                the seller's money. It was missing entirely: the seller both
                                declared the job done and collected for it, so a buyer who
                                never received anything had nothing to press and nothing to
                                withhold. Shown until they confirm, whatever the seller has
                                already marked — a seller ticking "complete" is their account
                                of the sale, not the buyer's. */}
                            {isBuyer
                              && ['BOOKED', 'COMPLETED'].includes(booking.status)
                              && ['PAID', 'TRANSFERRED'].includes(booking.paymentStatus)
                              && claim?.status !== 'OPEN' && !claimsError
                              && !booking.fulfilment?.buyerConfirmedAt && (
                              <button
                                onClick={() => { if (confirm('Confirm you received this? It releases the seller\'s payment.')) handleBookingAction(booking.id, 'received'); }}
                                className="px-3.5 py-2 rounded-lg bg-[#CDFF00] text-black font-black text-[9px] tracking-widest hover:scale-105 transition-all flex items-center gap-1"
                              >
                                <ShieldPlus className="w-3 h-3" /> Confirm received
</button>
                            )}

                            {/* The other half of protection: saying it went wrong. Opening a
                                claim freezes the payout, so the money cannot reach the seller
                                while it is being looked at — which is what stops the hold
                                period from becoming a deadline the buyer has to beat. */}
                            {isBuyer
                              && ['BOOKED', 'COMPLETED'].includes(booking.status)
                              && ['PAID', 'TRANSFERRED'].includes(booking.paymentStatus) && (
                              <button
                                disabled={claim?.status === 'OPEN'}
                                onClick={() => setClaiming({ orderType: 'BOOKING', orderId: booking.id, title: booking.listingTitle })}
                                className="px-3.5 py-2 rounded-lg bg-white/5 border border-white/10 text-gray-300 font-black text-[9px] tracking-widest hover:bg-white/10 hover:text-white transition-all flex items-center gap-1.5"
                              >
                                <ShieldX className="w-3 h-3" /> Report a problem
</button>
                            )}

                            {/* Not on an order nobody has paid for: offering the control there
                                invites a seller to tell a buyer their unpaid parcel shipped.
                                But the test is now "not explicitly unpaid" rather than
                                "explicitly paid", because paymentStatus is null on every
                                booking that predates payment tracking — and those are real,
                                confirmed sales whose seller had no way to update the buyer at
                                all. An explicit PENDING or AWAITING_PAYMENT still hides it. */}
                            {!isBuyer
                              && ['BOOKED', 'COMPLETED'].includes(booking.status)
                              && !['PENDING', 'AWAITING_PAYMENT', 'REFUNDED', 'FAILED'].includes(booking.paymentStatus)
                              && (
                              <button
                                onClick={() => setTracking({ order: booking, kind: 'booking', title: booking.listingTitle })}
                                className="px-3.5 py-2 rounded-lg bg-white/5 border border-white/10 text-white font-black text-[9px] tracking-widest hover:bg-white/10 transition-all flex items-center gap-1.5"
                              >
                                <Forklift className="w-3 h-3" /> Delivery
</button>
                            )}

                            {booking.status === 'BOOKED' && !isBuyer && ['PAID', 'TRANSFERRED'].includes(booking.paymentStatus) && (
                              <button
                                onClick={async () => {
                                  // Seller fulfilment is separate from buyer receipt approval.
                                  // Optional platform feedback never controls the payout.
                                  try {
                                    await bookingsApi.complete(booking.id);
                                    loadData();
                                    setFeedbackFor(booking);
                                  } catch (e) {
                                    dispatchToast(
                                      e?.response?.data?.error || 'Could not complete that order.',
                                      'error');
                                  }
                                }}
                                className="px-3.5 py-2 rounded-lg bg-[#CDFF00] text-black font-black text-[9px] tracking-widest hover:scale-105 transition-all flex items-center gap-1"
                              >
                                <CircleCheck className="w-3 h-3" /> Mark fulfilled
</button>
                            )}

                            {!['COMPLETED', 'CANCELLED'].includes(booking.status) && (() => {
                              // A pending INQUIRED request seen by the seller (e.g. an event
                              // "request to join") hasn't been confirmed yet, so rejecting it
                              // reads as "Decline" rather than "Cancel" — same cancel() call either way.
                              const isPendingRequest = booking.status === 'INQUIRED' && !isBuyer;
                              return (
                                <button
                                  onClick={() => { if (confirm(isPendingRequest ? 'Decline this request?' : 'Cancel this booking?')) handleBookingAction(booking.id, 'cancel'); }}
                                  className="px-3.5 py-2 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 font-black text-[9px] tracking-widest hover:bg-red-500/20 transition-all flex items-center gap-1"
                                >
                                  <CircleSlash className="w-3 h-3" /> {isPendingRequest ? 'Decline' : 'Cancel'}
</button>
                              );
                            })()}
                          </div>
                        </div>

                        {/* Who to contact and what they told you. Shown to the seller, who
                            is the one who has to act on it — and to the buyer, because a typo
                            in a delivery address is only findable if it is shown back. */}
                        {!isBuyer && ['BOOKED', 'COMPLETED'].includes(booking.status) && <DeliverTo order={booking} />}
                        <OrderJourney order={booking} forBuyer={isBuyer} claim={claim} />
                        {claim && <ClaimActions claim={claim} />}
                        <BuyerDetails booking={booking} />

                        {/* Renders itself away for anything with no delivery track — an
                            unpaid order, or a service that was never going to be shipped. */}
                        <OrderTracker fulfilment={booking.fulfilment} forBuyer={booking.role !== 'seller'} />

                        {counteringId === booking.id && (
                          <div className="mt-3 pt-3 border-t border-white/5 flex items-center gap-2">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              autoFocus
                              value={counterValue}
                              onChange={(e) => setCounterValue(e.target.value)}
                              placeholder={`Your counter price (${booking.currency})`}
                              className="flex-1 bg-white/[0.04] border border-white/10 rounded-lg px-3 py-2 text-white text-xs focus:outline-none focus:border-[#CDFF00] transition-colors"
                            />
                            <button
                              onClick={() => submitCounter(booking.id)}
                              disabled={counterBusy || !counterValue}
                              className="px-3.5 py-2 rounded-lg bg-[#CDFF00] text-black font-black text-[9px] tracking-widest hover:scale-105 transition-all disabled:opacity-40"
                            >
                              {counterBusy ? '…' : 'Send'}
</button>
                            <button
                              onClick={() => { setCounteringId(null); setCounterValue(''); }}
                              className="p-2 rounded-lg text-gray-500 hover:text-white hover:bg-white/5 transition-colors"
                            >
                              <CircleX className="w-3.5 h-3.5" />
</button>
                          </div>
                        )}
                        </article>
                      );
                    })
                  )}
                </div>
              )}

              {/* Tickets Tab — the holder's side: every event they're going to. */}
              {tab === 'tickets' && (
                <div className="space-y-2.5">
                  {tickets.map((t) => (
                    <Link
                      key={t.id}
                      to={`/tickets/${t.id}`}
                      className="glass rounded-2xl p-4 border border-white/5 hover:border-[#CDFF00]/30 transition-all flex items-center justify-between gap-3 group"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-black text-white tracking-tight truncate group-hover:text-[#CDFF00] transition-colors">
                          {t.eventTitle}
                        </p>
                        <p className="text-[9px] font-black tracking-widest text-gray-600 mt-0.5">
                          {t.ticketCode}
                          {t.eventStartsAt && ` · ${new Date(t.eventStartsAt).toLocaleDateString()}`}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`px-2.5 py-1 rounded-lg text-[8px] font-black tracking-widest ${
                          t.status === 'CHECKED_IN' ? 'bg-emerald-500/15 text-emerald-400'
                            : t.status === 'CANCELLED' ? 'bg-red-500/15 text-red-400'
                            : 'bg-[#CDFF00]/15 text-[#CDFF00]'
                        }`}>
                          {t.status === 'CHECKED_IN' ? 'Checked in' : t.status === 'CANCELLED' ? 'Void' : 'Valid'}
</span>
                      </div>
</Link>
                  ))}
                  <Link
                    to="/tickets"
                    className="block text-center text-[9px] font-black tracking-widest text-gray-500 hover:text-[#CDFF00] transition-colors pt-1"
                  >
                    Open full ticket wallet →
</Link>
                </div>
              )}

              {/* Door Tab — the organiser's side: one entry per event they're running. */}
              {tab === 'door' && (
                <div className="space-y-2.5">
                  <p className="text-xs text-gray-500 px-1">
                    Scan guests in from here — or type their ticket code if their screen won't cooperate.
                  </p>
                  {eventListings.map((l) => (
                    <Link
                      key={l.id}
                      to={`/events/${l.id}/door`}
                      className="glass rounded-2xl p-4 border border-white/5 hover:border-[#CDFF00]/30 transition-all flex items-center justify-between gap-3 group"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-black text-white tracking-tight truncate group-hover:text-[#CDFF00] transition-colors">
                          {l.title}
                        </p>
                        <p className="text-[9px] font-black tracking-widest text-gray-600 mt-0.5">
                          {l.eventStartsAt ? new Date(l.eventStartsAt).toLocaleString() : 'Date TBC'}
                          {l.eventVenue && ` · ${l.eventVenue}`}
                        </p>
                      </div>
                      <span className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#CDFF00] text-black text-[9px] font-black tracking-widest">
                        <QrCode className="w-3 h-3" /> Open door
</span>
</Link>
                  ))}
                </div>
              )}

              {/* Shop Tab — every field on the seller's shop card and shop page. */}
              {tab === 'shop' && <ShopManager user={user} />}

              {/* Writing an article and posting a vacancy, plus what you've already put out.
                  Both composers existed but were only reachable from /news and /jobs, which
                  nothing on the dashboard linked to. */}
              {tab === 'publishing' && <PublishingPanel />}

              {/* Listings Tab */}
              {tab === 'listings' && (
                <div className="space-y-3">
                  {hasEventListing && (
                    <p className="text-xs text-gray-500 px-1">
                      Running an event? Open the listing itself to buy tickets, or post updates about it.
                    </p>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {listings.length === 0 ? (
                    <div className="col-span-full">
                      <EmptyState icon={Boxes} title="Inventory Empty" desc="You don't have any active drops right now." cta={{ label: 'New Drop', to: '/create' }} />
                    </div>
                  ) : (
                    listings.map((listing) => {
                      const typeInfo = LISTING_TYPES.find((t) => t.value === listing.listingType) || LISTING_TYPES[0];
                      const TypeIcon = typeInfo.icon;
                      return (
                        <div key={listing.id} className="glass rounded-2xl p-3.5 border border-white/5 hover:border-[#CDFF00]/30 transition-all flex items-center gap-3.5 group">
                          <Link to={`/listing/${listing.id}`} className="w-11 h-11 rounded-xl bg-black border border-white/5 flex items-center justify-center text-[#CDFF00] group-hover:bg-[#CDFF00] group-hover:text-black transition-all shrink-0">
                            <TypeIcon className="w-5 h-5" />
</Link>
                          <Link to={`/listing/${listing.id}`} className="flex-1 min-w-0">
                            <h3 className="text-sm font-black text-white group-hover:text-[#CDFF00] transition-colors truncate tracking-tight">{listing.title}</h3>
                            <div className="flex items-center gap-2.5 mt-0.5 text-[9px] font-black tracking-widest text-gray-600">
                              <span>{typeInfo.label}</span>
                              <span className="text-[#CDFF00]">{formatPrice(listing.price, listing.currency)}</span>
                            </div>
</Link>
                          <button
                            onClick={() => setEditingListing(listing)}
                            className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-gray-400 hover:text-white hover:border-white/20 transition-all shrink-0"
                          >
                            <SquarePen className="w-3.5 h-3.5" />
</button>
                        </div>
                      );
                    })
                  )}
                  </div>
                </div>
              )}

              {/* Sales Tab */}
              {tab === 'sales' && (
                <div className="space-y-4">
                  <div className="glass rounded-2xl p-5 border border-[#CDFF00]/20 flex items-center justify-between">
                    <div>
                      <p className="text-[9px] font-black tracking-widest text-gray-500">Total revenue</p>
                      <p className="text-2xl font-black text-[#CDFF00] mt-1">{revenueText}</p>
                      {heldText && <p className="text-xs text-gray-400 mt-1">{heldText} held until buyers confirm they have it</p>}
                    </div>
                    <div className="text-right">
                      <p className="text-[9px] font-black tracking-widest text-gray-500">Paid sales</p>
                      <p className="text-2xl font-black text-white mt-1">{revenue.count}</p>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {salesBookings.length === 0 ? (
                      <EmptyState icon={ChartLine} title="No Sales Yet" desc="Completed bookings will show up here as sales once you mark them complete." />
                    ) : (
                      salesBookings.map((b) => (
                        <div key={b.id} className="glass rounded-2xl p-4 border border-white/5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <Link to={`/listing/${b.listingId}`} className="text-sm font-black text-white hover:text-[#CDFF00] transition-colors truncate block">
                              {b.listingTitle || 'Listing'}
</Link>
                            <p className="text-[9px] font-black tracking-widest text-gray-500 mt-0.5">
                              {b.buyerName} · {new Date(b.createdAt).toLocaleDateString()}
                              {b.quantity > 1 && ` · ${b.quantity}x`}
                            </p>
                          </div>
                          <span className="text-sm font-black text-[#CDFF00] shrink-0">{formatPrice(b.agreedPrice, b.currency)}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* Availability Tab */}
              {tab === 'availability' && (
                <AvailabilityTab listings={listings.filter((l) => SERVICE_TYPES.includes(l.listingType))} slots={slots} onChange={loadData} />
              )}

              {/* Payouts Tab */}
              {tab === 'payouts' && <BankConnection embedded />}

              {/* Notifications Tab */}
              {tab === 'notifications' && (
                <div className="max-w-3xl mx-auto space-y-2.5">
                  {notifications.length === 0 ? (
                    <EmptyState icon={BellDot} title="Node Silent" desc="You have no unread alerts at the moment." />
                  ) : (
                    notifications.map((notif) => (
                      <div
                        key={notif.id}
                        onClick={() => { markNotifRead(notif.id); navigate(`/notifications/${notif.id}`); }}
                        className={`glass rounded-2xl px-4 py-3 cursor-pointer border transition-all ${!notif.read ? 'border-[#CDFF00]/50 bg-[#CDFF00]/5' : 'border-white/5 bg-black/40 hover:border-white/10'}`}
                      >
                        <div className="flex items-baseline justify-between gap-3">
                          <h4 className={`text-xs tracking-[0.1em] truncate ${!notif.read ? 'text-[#CDFF00] font-black' : 'text-gray-400 font-bold'}`}>{notif.title}</h4>
                          <span className="text-[9px] font-black tracking-[0.2em] text-gray-700 shrink-0">{new Date(notif.createdAt).toLocaleDateString()}</span>
                        </div>
                        <p className={`text-sm mt-1 font-medium ${!notif.read ? 'text-white' : 'text-gray-500'}`}>{notif.message}</p>
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </motion.div>
      </div>

      {/* Only ever the buyer rating the seller now -- completion no longer opens this. */}
      {reviewing && (
        <ReviewModal
          title="Rate this transaction"
          subjectName={reviewing.booking.sellerName}
          context={reviewing.booking.listingTitle}
          submitLabel="Submit review"
          onClose={() => setReviewing(null)}
          onSubmit={async ({ rating, comment }) => {
            await reviewsApi.create({ bookingId: reviewing.booking.id, rating, comment });
            setReviewing(null);
            loadData();
          }}
        />
      )}

      {feedbackFor && (
        <PlatformFeedbackModal
          onClose={() => setFeedbackFor(null)}
          onSubmit={async ({ rating, improvement }) => {
            await feedbackApi.submit({
              rating,
              improvement,
              bookingId: feedbackFor.id,
              authorRole: 'SELLER',
            });
            setFeedbackFor(null);
            dispatchToast('Thanks — that goes straight to the team.', 'success');
          }}
        />
      )}

      {tracking && (
        <TrackingUpdateModal
          order={tracking.order}
          title={tracking.title}
          onSubmit={submitTracking}
          onDone={applyTracked}
          onClose={() => setTracking(null)}
        />
      )}

      {claiming && (
        <ClaimModal
          claim={claiming}
          onClose={() => setClaiming(null)}
          // Reload rather than patch one row: opening a claim freezes the payout, which the
          // order's own status line reflects, so the whole board can read differently.
          onRaised={loadData}
        />
      )}

      {editingListing && (
        <EditListingModal
          listing={editingListing}
          onClose={() => setEditingListing(null)}
          onSaved={(updated) => {
            setListings((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
            setEditingListing(null);
          }}
        />
      )}
    </div>
  );
}

/**
 * Edit a listing from the dashboard.
 *
 * <p>This used to be price and the negotiable flag, and nothing else — so a typo in a title,
 * a wrong city or a description that needed a sentence adding could not be corrected at all.
 * The only route was to delete the listing and post it again, which loses its age, its views
 * and any saves against it.
 *
 * <p>Nothing new was needed on the server: PATCH /listings/{id} has always accepted title,
 * description, city and status alongside price, and ignores any key it is not sent. The form
 * had simply never offered them.
 */
const EDITABLE_CATEGORIES = ['GOODS', 'FASHION', 'FOOD', 'HAIR_BEAUTY', 'SKILL'];

function EditListingModal({ listing, onClose, onSaved }) {
  const [title, setTitle] = useState(listing.title || '');
  const [description, setDescription] = useState(listing.description || '');
  const [price, setPrice] = useState(listing.price);
  const [city, setCity] = useState(listing.locationCity || '');
  const [negotiable, setNegotiable] = useState(listing.negotiable);
  const [saving, setSaving] = useState(false);
  // Category can be corrected between the simple ones — a haircut posted under Goods was sold
  // with a cart and delivery. Events, luggage and rentals carry fields this form doesn't, so
  // they stay where they are (the server enforces the same rule).
  const switchable = EDITABLE_CATEGORIES.includes(listing.listingType);
  const [listingType, setListingType] = useState(listing.listingType);
  const [serviceRows, setServiceRows] = useState(() => {
    const rows = toEditorRows(listing.meta);
    return rows.length ? rows : [{ name: '', price: '', durationMins: '' }];
  });
  const isService = isServiceType(listingType);
  const hasMenu = isService && completeRows(serviceRows).length > 0;

  const save = async () => {
    if (!title.trim()) { dispatchToast('A listing needs a title', 'error'); return; }
    if (!(Number(price) > 0)) { dispatchToast('Price must be more than zero', 'error'); return; }
    setSaving(true);
    try {
      const res = await listingsApi.update(listing.id, {
        title: title.trim(),
        description: description.trim(),
        price: Number(price),
        city: city.trim(),
        negotiable,
        ...(listingType !== listing.listingType ? { listingType } : {}),
        // Always sent for a service so removing every row really clears the menu; the
        // server sets the headline price from the cheapest one.
        ...(isService ? { meta: writeServices(listing.meta, serviceRows) } : {}),
      });
      dispatchToast('Listing updated', 'success');
      onSaved(res.data);
    } catch (e) {
      // The server explains a refusal — a lapsed subscription blocks selling actions, and
      // "Failed to update listing" over the top of that says nothing about what to do.
      dispatchToast(e.response?.data?.error || 'Failed to update listing', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center px-4">
      <div onClick={onClose} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
      <div className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto bg-[#0a0a0a] border border-white/10 rounded-2xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-bold text-white truncate pr-2">{listing.title}</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10 text-gray-500 shrink-0"><CircleX className="w-4 h-4" /></button>
        </div>
        <label className="text-[10px] font-bold text-gray-400 tracking-widest mb-1.5 block">Title</label>
        <input
          type="text" value={title} onChange={(e) => setTitle(e.target.value)}
          className="w-full bg-white/[0.04] border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm outline-none focus:border-[#CDFF00] mb-3"
        />

        <label className="text-[10px] font-bold text-gray-400 tracking-widest mb-1.5 block">Description</label>
        <textarea
          value={description} onChange={(e) => setDescription(e.target.value)} rows={4}
          className="w-full bg-white/[0.04] border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm outline-none focus:border-[#CDFF00] mb-3 resize-y"
        />

        {switchable && (
          <>
            <label className="text-[10px] font-bold text-gray-400 tracking-widest mb-1.5 block">Category</label>
            <select
              value={listingType} onChange={(e) => setListingType(e.target.value)}
              className="w-full bg-white/[0.04] border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm outline-none focus:border-[#CDFF00] mb-3"
            >
              {LISTING_TYPES.filter((t) => EDITABLE_CATEGORIES.includes(t.value)).map((t) => (
                <option key={t.value} value={t.value} className="bg-black">{t.label}</option>
              ))}
            </select>
          </>
        )}

        {isService && (
          <>
            <label className="text-[10px] font-bold text-gray-400 tracking-widest mb-1 block">Services &amp; prices</label>
            <p className="text-[10px] text-gray-500 mb-2">Name · price · minutes. Buyers pick one when they book.</p>
            <div className="mb-3">
              <ServiceMenuEditor
                compact
                rows={serviceRows}
                currency={listing.currency}
                onChange={(rows) => {
                  setServiceRows(rows);
                  const lowest = lowestPrice(rows);
                  if (lowest != null) setPrice(lowest);
                }}
              />
            </div>
          </>
        )}

        <label className="text-[10px] font-bold text-gray-400 tracking-widest mb-1.5 block">
          {hasMenu ? `Starting price (${listing.currency}) — your cheapest service` : `Price (${listing.currency})`}
        </label>
        <input
          type="number" value={price} onChange={(e) => setPrice(e.target.value)} readOnly={hasMenu}
          className={`w-full bg-white/[0.04] border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm outline-none focus:border-[#CDFF00] mb-3 ${hasMenu ? 'opacity-60' : ''}`}
        />

        <label className="text-[10px] font-bold text-gray-400 tracking-widest mb-1.5 block">City</label>
        <input
          type="text" value={city} onChange={(e) => setCity(e.target.value)} list="edit-listing-cities"
          placeholder="e.g. Lublin"
          className="w-full bg-white/[0.04] border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm outline-none focus:border-[#CDFF00] mb-3"
        />
        <datalist id="edit-listing-cities">
          {POLISH_CITIES.map((c) => <option key={c} value={c} />)}
        </datalist>
        <label className="flex items-center gap-2 text-sm text-gray-300 mb-5 cursor-pointer">
          <input type="checkbox" checked={negotiable} onChange={(e) => setNegotiable(e.target.checked)} className="accent-[#CDFF00] w-4 h-4" />
          Open to negotiation
        </label>
        <button
          onClick={save} disabled={saving}
          className="w-full py-2.5 rounded-xl bg-[#CDFF00] text-black font-bold text-sm hover:bg-[#d9ff33] active:scale-[0.99] transition-all disabled:opacity-60"
        >
          {saving ? 'Saving…' : 'Save changes'}
</button>
      </div>
    </div>
  );
}

/* Seller's slot calendar: add an open slot for one of their service listings, see status. */
function AvailabilityTab({ listings, slots, onChange }) {
  const [listingId, setListingId] = useState(listings[0]?.id || '');
  const [date, setDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [saving, setSaving] = useState(false);

  const addSlot = async () => {
    if (!listingId || !date || !startTime || !endTime) {
      dispatchToast('Fill in the listing, date, and both times', 'error');
      return;
    }
    setSaving(true);
    try {
      await availabilityApi.create(listingId, `${date}T${startTime}:00`, `${date}T${endTime}:00`);
      dispatchToast('Slot added', 'success');
      setStartTime(''); setEndTime('');
      onChange();
    } catch (e) {
      dispatchToast(e.response?.data?.error || 'Failed to add slot', 'error');
    } finally {
      setSaving(false);
    }
  };

  const removeSlot = async (id) => {
    try {
      await availabilityApi.remove(id);
      onChange();
    } catch {
      dispatchToast('Could not remove slot', 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* Add slot form */}
      <div className="glass rounded-2xl p-4 border border-white/5">
        <h3 className="text-[10px] font-black tracking-widest text-gray-500 mb-3">Open a new slot</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-2.5">
          <select
            value={listingId} onChange={(e) => setListingId(e.target.value)}
            className="bg-white/[0.04] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#CDFF00] sm:col-span-2"
          >
            {listings.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
          </select>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
            className="bg-white/[0.04] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#CDFF00]" />
          <div className="grid grid-cols-2 gap-2.5">
            <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)}
              className="bg-white/[0.04] border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-[#CDFF00]" />
            <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)}
              className="bg-white/[0.04] border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-[#CDFF00]" />
          </div>
        </div>
        <button
          onClick={addSlot} disabled={saving}
          className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#CDFF00] text-black font-bold text-xs hover:bg-[#d9ff33] active:scale-95 transition-all disabled:opacity-60 flex items-center justify-center gap-2"
        >
          <CirclePlus className="w-4 h-4" /> Add slot
</button>
      </div>

      {/* Slot list */}
      <div className="space-y-2.5">
        {slots.length === 0 ? (
          <EmptyState icon={CalendarRange} title="No Slots Yet" desc="Open a slot above so buyers can book a specific appointment time." />
        ) : (
          slots.map((s) => (
            <div key={s.id} className="glass rounded-2xl p-4 border border-white/5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-white truncate">{s.listingTitle}</p>
                <p className="text-xs text-gray-500 mt-0.5">
                  {new Date(s.startTime).toLocaleDateString()} · {new Date(s.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}–{new Date(s.endTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className={`px-2.5 py-1 rounded-lg text-[9px] font-black tracking-widest ${s.booked ? 'bg-[#CDFF00]/15 text-[#CDFF00]' : 'bg-white/5 text-gray-400'}`}>
                  {s.booked ? 'Booked' : 'Open'}
</span>
                {!s.booked && (
                  <button onClick={() => removeSlot(s.id)} className="w-8 h-8 rounded-lg bg-red-500/10 border border-red-500/20 flex items-center justify-center text-red-400 hover:bg-red-500/20 transition-all">
                    <Eraser className="w-3.5 h-3.5" />
</button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/**
 * One storefront order, from either side.
 *
 * The same card serves the buyer and the seller: both need to see what was bought, what it
 * cost, and where it is. The only difference is the seller's update control, which is
 * passed in rather than decided here — the parent knows which orders are theirs to fulfil.
 */
function ShopOrderCard({ order, onTrack, forBuyer = false, claim, onReport, onReceive, receiptDisabled }) {
  const shipping = Number(order.fulfilment?.shippingPrice) || 0;
  const goods = Number(order.totalPrice) || 0;
  const paidState = SHOP_ORDER_STATES[order.status] || { label: order.status, color: 'bg-gray-800 text-gray-400' };

  return (
    <div className="glass rounded-2xl p-4 border border-white/5 hover:border-[#CDFF00]/20 transition-all">
      <div className="flex items-start gap-3">
        <div className="w-12 h-12 rounded-lg overflow-hidden bg-black border border-white/10 shrink-0">
          <SmartImage src={order.productImageUrl} alt="" fallbackIcon={Box} className="w-full h-full object-cover" />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className={`px-2 py-0.5 rounded text-[9px] font-black tracking-[0.15em] ${paidState.color}`}>
              {paidState.label}
</span>
            <span className="text-[9px] font-bold text-gray-600 tracking-widest">
              {new Date(order.createdAt).toLocaleDateString()}
</span>
          </div>

          <p className="text-sm font-black text-white tracking-tight truncate">{order.productName}</p>

          <div className="flex flex-wrap items-center gap-3 mt-1 text-[9px] font-black tracking-[0.1em] text-gray-500">
            <span>Qty {order.quantity}</span>
            <span className="text-[#CDFF00]">{formatPrice(goods + shipping, order.currency)}</span>
            {!forBuyer && order.customerName && <span className="text-gray-400 normal-case">Buyer: {order.customerName}</span>}
            {/* Postage is named separately rather than folded into the total: it is what the
                seller charged to send it, and the buyer is entitled to see it as its own number. */}
            {shipping > 0 && (
              <span className="text-gray-600 normal-case font-bold">
                incl. {formatPrice(shipping, order.currency)} delivery
</span>
            )}
          </div>
        </div>

        {onTrack && (
          <button
            onClick={onTrack}
            className="px-3.5 py-2 rounded-lg bg-white/5 border border-white/10 text-white font-black text-[9px] tracking-widest hover:bg-white/10 transition-all flex items-center gap-1.5 shrink-0"
          >
            <Forklift className="w-3 h-3" /> Delivery
</button>
        )}
      </div>

      {!forBuyer && ['PAID', 'FULFILLED'].includes(order.status) && <DeliverTo order={order} />}
      <OrderJourney order={order} forBuyer={forBuyer} claim={claim} />
      {claim && <ClaimActions claim={claim} />}
      <OrderTracker fulfilment={order.fulfilment} forBuyer={forBuyer} />
      {forBuyer && ['PAID', 'FULFILLED'].includes(order.status) && <div className="flex flex-wrap gap-3 mt-4">{!order.fulfilment?.buyerConfirmedAt && claim?.status !== 'OPEN' && <button disabled={receiptDisabled} onClick={onReceive} className="min-h-11 px-4 rounded-xl bg-[#CDFF00] text-black text-sm font-semibold">Confirm received</button>}<button disabled={claim?.status === 'OPEN'} onClick={onReport} className="min-h-11 px-4 rounded-xl border border-white/20 text-sm disabled:opacity-50">{claim?.status === 'OPEN' ? 'Problem under review' : 'Report a problem'}</button></div>}
    </div>
  );
}

/** Commercial state of a storefront order — separate from where the parcel is. */
const SHOP_ORDER_STATES = {
  AWAITING_PAYMENT: { label: 'Awaiting payment', color: 'bg-gray-800 text-gray-400' },
  PAID: { label: 'Paid', color: 'bg-emerald-500/15 text-emerald-400' },
  FULFILLED: { label: 'Fulfilled', color: 'bg-green-500/15 text-green-400' },
  CANCELLED: { label: 'Cancelled', color: 'bg-red-500/15 text-red-400' },
  REFUNDED: { label: 'Refunded', color: 'bg-amber-500/15 text-amber-400' },
};

/**
 * The buyer's contact details and their answers to the seller's checkout questions.
 *
 * <p>Collapsed behind a summary line rather than always open: on a seller's list of twenty
 * bookings, twenty address blocks is a wall. It opens on the one they are working on.
 *
 * <p>Renders nothing at all for bookings placed before any of this was captured — an empty
 * panel headed "Buyer details" says the details are missing rather than that the feature is
 * newer than the order.
 */
function BuyerDetails({ booking }) {
  const [open, setOpen] = useState(false);

  const rows = [
    { label: 'Name', value: booking.customerName },
    { label: 'Email', value: booking.customerEmail },
    { label: 'Phone', value: booking.customerPhone },
    { label: 'Address', value: booking.deliveryAddress },
  ].filter((r) => r.value);

  // Free text on both sides — the prompts are the seller's own words and the answers are
  // the buyer's, so this is displayed and never interpreted.
  let answers = [];
  try {
    const parsed = booking.checkoutAnswers ? JSON.parse(booking.checkoutAnswers) : null;
    if (parsed && typeof parsed === 'object') answers = Object.entries(parsed);
  } catch {
    // Malformed JSON costs the answers, not the card.
  }

  if (rows.length === 0 && answers.length === 0) return null;

  return (
    <div className="mt-3 pt-3 border-t border-white/5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 text-[9px] font-black tracking-[0.2em] text-gray-500 hover:text-white transition-colors"
      >
        <CircleUser className="w-3.5 h-3.5" />
        Buyer details
        {answers.length > 0 && (
          <span className="text-[#CDFF00]">· {answers.length} answered</span>
        )}
        <span className="text-gray-600">{open ? '−' : '+'}</span>
</button>

      {open && (
        <div className="mt-2.5 space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
            {rows.map((r) => (
              <div key={r.label} className="min-w-0">
                <span className="block text-[9px] font-black tracking-widest text-gray-600">{r.label}</span>
                {/* Tappable on a phone: a seller reading an order wants to call or mail the
                    buyer from here, not copy the value out by hand. */}
                {r.label === 'Email' ? (
                  <a href={`mailto:${r.value}`} className="text-xs text-[#CDFF00] hover:underline break-all">{r.value}</a>
                ) : r.label === 'Phone' ? (
                  <a href={`tel:${r.value}`} className="text-xs text-[#CDFF00] hover:underline">{r.value}</a>
                ) : (
                  <span className="text-xs text-gray-300 whitespace-pre-wrap break-words">{r.value}</span>
                )}
              </div>
            ))}
          </div>

          {answers.length > 0 && (
            <div className="pt-2 mt-1 border-t border-white/5 space-y-1.5">
              {answers.map(([prompt, answer]) => (
                <div key={prompt} className="min-w-0">
                  <span className="block text-[9px] font-black tracking-widest text-gray-600">{prompt}</span>
                  <span className="text-xs text-gray-300 break-words">{String(answer)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function EmptyState({ icon: Icon, title, desc, cta }) {
  return (
    <div className="text-center py-10 glass rounded-2xl border border-white/5 bg-white/2">
      <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center mx-auto mb-3 border border-white/5">
        <Icon className="w-5 h-5 text-white/20" />
      </div>
      <h3 className="text-base font-black text-white tracking-[0.1em] mb-1.5">{title}</h3>
      <p className="text-gray-500 mb-4 font-bold tracking-widest text-[10px] max-w-xs mx-auto leading-relaxed">{desc}</p>
      {cta && (
        <Link to={cta.to} className="inline-flex px-6 py-2.5 rounded-lg bg-[#CDFF00] text-black font-black tracking-widest hover:scale-105 transition-all text-[9px]">
          {cta.label}
</Link>
      )}
    </div>
  );
}
