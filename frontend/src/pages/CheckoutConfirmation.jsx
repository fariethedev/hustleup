import { useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams, Link } from 'react-router-dom';
import { motion as Motion } from 'framer-motion';
import {
  CircleCheckBig, ShoppingBasket, MessagesSquare, Loader, ClipboardCheck, CircleAlert,
  Store, CircleUserRound, Hourglass, MapPin, AtSign, ShieldPlus, MoveRight,
} from 'lucide-react';
import { formatPrice } from '../utils/constants';
import { bookingsApi } from '../api/client';
import { describeMethod } from '../utils/shipping';
import { groupBySeller, readOrderSnapshot } from '../utils/orderSellers';
import SmartImage from '../components/SmartImage';
import OrderNextSteps from '../components/OrderNextSteps';

/**
 * Post-purchase screen.
 *
 * Reached two ways, which is why it does not simply trust router state:
 *  1. In-app, when nothing in the basket could be charged yet (every line needs the seller
 *     to accept first) — `state` carries the order summary.
 *  2. Redirected back from Stripe after paying — a full page load with only `?session_id=`.
 *     Checkout saved a snapshot of the order just before the redirect, so the page can still
 *     show what was bought and from whom, and it verifies the session server-side rather than
 *     waiting on a webhook the browser cannot see.
 *
 * Layout: a status banner that answers "did it work", then the order grouped by seller (each
 * seller fulfils their own part, so that is how the buyer needs to read it) beside a receipt
 * and the next steps.
 */
export default function CheckoutConfirmation() {
  const { state } = useLocation();
  const [params] = useSearchParams();
  const sessionId = params.get('session_id');
  const cameFromStripe = params.get('payment') === 'success';

  // 'idle' when there is nothing to verify (ordinary in-app arrival).
  const [confirming, setConfirming] = useState(sessionId ? 'working' : 'idle');
  const [confirmed, setConfirmed] = useState([]);

  // Router state wins; the snapshot is only for the Stripe return, where state is gone. A
  // payment started from the dashboard also lands here, so a snapshot left by an earlier
  // basket in this tab is dropped when none of the confirmed bookings are in it.
  const order = useMemo(() => {
    if (state) return state;
    if (!sessionId && !cameFromStripe) return null;
    const snap = readOrderSnapshot();
    if (!snap || !confirmed.length) return snap;
    const ids = new Set(snap.items.map((i) => String(i.listingId)));
    return confirmed.some((b) => ids.has(String(b.listingId))) ? snap : null;
  }, [state, sessionId, cameFromStripe, confirmed]);

  useEffect(() => {
    if (!sessionId) return;
    bookingsApi.confirmPayment(sessionId)
      .then((r) => {
        setConfirmed(Array.isArray(r.data) ? r.data : []);
        // 202 means Stripe has not settled it yet — a real state for bank redirects, and not
        // a failure. A 200 is paid even with no bookings in it: a basket of shop products
        // confirms its orders without returning any bookings.
        setConfirming(r.status === 202 ? 'pending' : 'done');
      })
      .catch(() => setConfirming('failed'));
  }, [sessionId]);

  // Lines to show: the snapshot when there is one, otherwise rebuilt from the confirmed
  // bookings so the page still says what was bought and from whom.
  const items = useMemo(() => {
    if (order?.items?.length) return order.items;
    return confirmed.map((b) => ({
      listingId: b.id,
      title: b.listingTitle || 'Your order',
      image: b.listingImage,
      quantity: b.quantity || 1,
      currency: b.currency,
      lineTotal: Number(b.agreedPrice ?? b.offeredPrice) || 0,
      sellerId: b.sellerId,
      sellerName: b.sellerName,
      shippingMethod: b.fulfilment?.shippingMethod,
    }));
  }, [order, confirmed]);

  const currency = order?.currency || items[0]?.currency || 'PLN';
  const groups = groupBySeller(items);
  const awaiting = order?.awaitingApproval?.length || 0;
  const paidNow = confirming === 'done' || (!sessionId && cameFromStripe);
  // Nothing was charged: every line went to its seller as a request.
  const requestOnly = !sessionId && !cameFromStripe && awaiting > 0;
  const first = confirmed[0];
  const lineTotal = (item) => item.lineTotal ?? (item.negotiatedPrice ?? item.price) * (item.quantity || 1);

  // Landed here with nothing to show (bookmark, refresh in a new tab): say so plainly rather
  // than announcing an order that may not exist.
  if (!order && !sessionId && !cameFromStripe) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center px-4">
        <div className="text-center max-w-sm space-y-4">
          <ShoppingBasket className="w-12 h-12 mx-auto text-gray-600" />
          <h1 className="text-2xl font-black text-white tracking-tight">No recent order here</h1>
          <p className="text-sm text-gray-400">Your orders and their progress are always on your dashboard.</p>
          <Link to="/dashboard" className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#CDFF00] text-black font-black text-xs tracking-widest">
            Go to my orders <MoveRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    );
  }

  const banner = confirming === 'working'
    ? { tone: 'neutral', icon: Loader, spin: true, eyebrow: 'One moment', title: 'Confirming your payment…', body: 'Checking with Stripe. This usually takes a second or two.' }
    : confirming === 'pending'
      ? { tone: 'amber', icon: Hourglass, eyebrow: 'Payment processing', title: 'Order placed — payment settling', body: 'Your bank is still clearing the payment. The order updates on its own once it does — you don’t need to pay again.' }
      : confirming === 'failed'
        ? { tone: 'amber', icon: CircleAlert, eyebrow: 'Couldn’t confirm yet', title: 'We’re checking your payment', body: 'If the payment went through, your order updates shortly on its own. Check your orders before paying again.' }
        : requestOnly
          ? { tone: 'lime', icon: Hourglass, eyebrow: 'Request sent', title: 'Waiting for the seller', body: 'Nothing has been charged. You’ll be notified when the seller accepts, and can pay from your orders.' }
          : { tone: 'lime', icon: CircleCheckBig, eyebrow: 'Payment received', title: 'Order confirmed', body: groups.length > 1 ? `Your order has gone to ${groups.length} sellers. Each one prepares their part separately.` : 'Your order has gone to the seller. They’ll confirm and start preparing it.' };

  const toneClasses = {
    lime: 'border-[#CDFF00]/30 bg-[radial-gradient(ellipse_at_top_left,rgba(205,255,0,0.14),transparent_60%)]',
    amber: 'border-amber-500/30 bg-[radial-gradient(ellipse_at_top_left,rgba(245,158,11,0.12),transparent_60%)]',
    neutral: 'border-white/10 bg-white/[0.02]',
  }[banner.tone];
  const iconClasses = {
    lime: 'bg-[#CDFF00] text-black shadow-[0_0_40px_rgba(205,255,0,0.35)]',
    amber: 'bg-amber-400 text-black',
    neutral: 'bg-white/10 text-white',
  }[banner.tone];
  const BannerIcon = banner.icon;

  const firstName = order?.customer?.fullName?.trim().split(/\s+/)[0];
  const onlySeller = groups.length === 1 ? groups[0] : null;
  const messageHref = onlySeller?.sellerId ? `/dm/${encodeURIComponent(onlySeller.sellerId)}` : '/dm';
  const hasTotals = order && Number.isFinite(order.total);

  return (
    <div className="min-h-screen text-white px-4 sm:px-6 pt-6 sm:pt-10 pb-16">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* ── Status: answers "did it work" before anything else ── */}
        <Motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className={`rounded-3xl border p-5 sm:p-7 ${toneClasses}`}
          aria-live="polite"
        >
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6">
            <Motion.span
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ delay: 0.1, type: 'spring', stiffness: 260 }}
              className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center shrink-0 ${iconClasses}`}
            >
              <BannerIcon className={`w-7 h-7 sm:w-8 sm:h-8 ${banner.spin ? 'animate-spin' : ''}`} />
            </Motion.span>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-black tracking-widest text-gray-400">{banner.eyebrow}</p>
              <h1 className="mt-1 text-2xl sm:text-3xl font-black tracking-tight">
                {firstName && confirming !== 'working' ? `Thanks, ${firstName}. ` : ''}{banner.title}
              </h1>
              <p className="mt-1.5 text-sm text-gray-400 leading-relaxed max-w-2xl">{banner.body}</p>
            </div>
            <Link
              to="/dashboard"
              className="hidden sm:inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#CDFF00] text-black font-black text-[11px] tracking-widest hover:brightness-110 transition shrink-0"
            >
              <ClipboardCheck className="w-4 h-4" /> Track order
            </Link>
          </div>
          {paidNow && awaiting > 0 && (
            <p className="mt-4 flex items-start gap-2 text-xs text-gray-300 rounded-xl border border-white/10 bg-black/30 p-3">
              <Hourglass className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#CDFF00]" />
              {awaiting === 1 ? '1 item needs' : `${awaiting} items need`} the seller to accept first and
              {awaiting === 1 ? ' hasn’t' : ' haven’t'} been charged yet. You can pay from your orders once accepted.
            </p>
          )}
        </Motion.section>

        <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-5 items-start">
          {/* ── Left: the order, one card per seller ── */}
          <div className="space-y-4">
            {groups.length === 0 && confirming === 'working' && (
              <div className="rounded-2xl border border-white/10 bg-[#0E0E0E] p-6 text-sm text-gray-500 flex items-center gap-3">
                <Loader className="w-4 h-4 animate-spin" /> Loading your order…
              </div>
            )}

            {groups.map((group, gi) => {
              const SellerIcon = group.isShop ? Store : CircleUserRound;
              const method = describeMethod(group.items.find((i) => i.shippingMethod)?.shippingMethod, true);
              const postage = group.items.reduce((acc, i) => acc + (Number(i.shippingPrice) || 0), 0);
              return (
                <Motion.section
                  key={group.key}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.08 * gi }}
                  className="rounded-2xl border border-white/10 bg-[#0E0E0E] overflow-hidden"
                  aria-label={`Order from ${group.name}`}
                >
                  <header className="flex items-center gap-3 px-4 py-3 border-b border-white/5">
                    <span className="w-9 h-9 rounded-xl bg-[#CDFF00]/10 border border-[#CDFF00]/25 flex items-center justify-center shrink-0">
                      <SellerIcon className="w-4 h-4 text-[#CDFF00]" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-black tracking-widest text-gray-500">
                        {group.isShop ? 'Sold by shop' : 'Sold by'}
                      </p>
                      {group.href
                        ? <Link to={group.href} className="block truncate text-sm font-bold text-white hover:underline">{group.name}</Link>
                        : <p className="truncate text-sm font-bold text-white">{group.name}</p>}
                    </div>
                    {group.sellerId && (
                      <Link
                        to={`/dm/${encodeURIComponent(group.sellerId)}`}
                        className="inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg border border-white/10 text-[11px] font-bold text-gray-300 hover:text-white hover:bg-white/5 shrink-0"
                      >
                        <MessagesSquare className="w-3.5 h-3.5" /> Message
                      </Link>
                    )}
                  </header>

                  <ul className="divide-y divide-white/5">
                    {group.items.map((item) => (
                      <li key={item.listingId} className="flex items-center gap-3 px-4 py-3">
                        <div className="w-14 h-14 rounded-xl overflow-hidden bg-white/[0.04] shrink-0">
                          <SmartImage src={item.image} alt={item.title} fallbackIcon={ShoppingBasket} className="w-full h-full object-cover" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-white truncate">{item.title}</p>
                          <p className="text-xs text-gray-500 mt-0.5">Qty {item.quantity || 1}</p>
                        </div>
                        <p className="text-sm font-black text-white shrink-0 tabular-nums">
                          {formatPrice(lineTotal(item), item.currency || currency)}
                        </p>
                      </li>
                    ))}
                  </ul>

                  {method && (
                    <footer className="flex items-center gap-2.5 px-4 py-3 border-t border-white/5 bg-white/[0.015] text-xs">
                      <method.icon className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                      <span className="text-gray-300 font-semibold">{method.label}</span>
                      <span className="text-gray-500 truncate hidden sm:inline">· {method.hint}</span>
                      <span className={`ml-auto font-bold shrink-0 ${postage > 0 ? 'text-white' : 'text-[#CDFF00]'}`}>
                        {postage > 0 ? formatPrice(postage, currency) : 'Free'}
                      </span>
                    </footer>
                  )}
                </Motion.section>
              );
            })}

            {/* Where it is going and where updates are sent, so a typo is caught now rather
                than when a parcel goes missing. */}
            {(order?.customer?.email || order?.customer?.address) && (
              <section className="rounded-2xl border border-white/10 bg-[#0E0E0E] p-4 grid gap-3 sm:grid-cols-2">
                {order.customer.address && (
                  <div className="flex gap-2.5 min-w-0">
                    <MapPin className="w-4 h-4 text-gray-500 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-[10px] font-black tracking-widest text-gray-500">Delivering to</p>
                      <p className="text-sm text-gray-200 whitespace-pre-line break-words">{order.customer.address}</p>
                    </div>
                  </div>
                )}
                {order.customer.email && (
                  <div className="flex gap-2.5 min-w-0">
                    <AtSign className="w-4 h-4 text-gray-500 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-[10px] font-black tracking-widest text-gray-500">Updates sent to</p>
                      <p className="text-sm text-gray-200 truncate">{order.customer.email}</p>
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>

          {/* ── Right: receipt, next steps, actions ── */}
          <aside className="space-y-4 lg:sticky lg:top-20">
            {hasTotals && (
              <section className="rounded-2xl border border-white/10 bg-[#0E0E0E] p-5">
                <h2 className="text-xs font-black tracking-widest mb-3">Summary</h2>
                <dl className="space-y-2 text-xs">
                  <div className="flex justify-between"><dt className="text-gray-400">Items</dt><dd className="font-bold">{formatPrice(order.subtotal ?? order.total, currency)}</dd></div>
                  {order.shipping != null && (
                    <div className="flex justify-between"><dt className="text-gray-400">Delivery</dt><dd className={order.shipping > 0 ? 'font-bold' : 'font-bold text-[#CDFF00]'}>{order.shipping > 0 ? formatPrice(order.shipping, currency) : 'Free'}</dd></div>
                  )}
                  {order.protection > 0 && (
                    <div className="flex justify-between"><dt className="text-gray-400">Buyer protection</dt><dd className="font-bold">{formatPrice(order.protection, currency)}</dd></div>
                  )}
                  <div className="flex justify-between items-baseline pt-2.5 mt-1 border-t border-white/10">
                    <dt className="font-black tracking-widest">{requestOnly ? 'Total when accepted' : 'Total'}</dt>
                    <dd className="text-2xl font-black text-[#CDFF00] tabular-nums">{formatPrice(order.total, currency)}</dd>
                  </div>
                </dl>
                {order.protection > 0 && (
                  <p className="mt-3 flex items-start gap-1.5 text-[11px] text-gray-500 leading-relaxed">
                    <ShieldPlus className="w-3.5 h-3.5 text-[#CDFF00] shrink-0 mt-0.5" />
                    Your money is held until you confirm the order arrived.
                  </p>
                )}
              </section>
            )}

            <OrderNextSteps
              paid={paidNow}
              status={first?.fulfilment?.fulfilmentStatus}
              method={first?.fulfilment?.shippingMethod || items.find((i) => i.shippingMethod)?.shippingMethod}
            />

            <div className="grid grid-cols-1 gap-2.5">
              <Link
                to="/dashboard"
                className="flex items-center justify-center gap-2 py-3.5 rounded-xl bg-[#CDFF00] text-black font-black text-[11px] tracking-widest hover:brightness-110 transition sm:hidden"
              >
                <ClipboardCheck className="w-4 h-4" /> Track order
              </Link>
              <div className="grid grid-cols-2 gap-2.5">
                <Link
                  to={messageHref}
                  className="flex items-center justify-center gap-2 py-3.5 rounded-xl border border-white/10 bg-white/5 font-black text-[11px] tracking-widest hover:bg-white/10 transition-colors"
                >
                  <MessagesSquare className="w-4 h-4" /> {onlySeller ? 'Message seller' : 'Messages'}
                </Link>
                <Link
                  to="/explore"
                  className="flex items-center justify-center gap-2 py-3.5 rounded-xl border border-white/10 bg-white/5 font-black text-[11px] tracking-widest hover:bg-white/10 transition-colors"
                >
                  Keep shopping
                </Link>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
