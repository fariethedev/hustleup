import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion as Motion, AnimatePresence } from "framer-motion";
import { useDispatch, useSelector } from 'react-redux';
import { MoveLeft, ShieldPlus, ShoppingBasket, LockKeyhole, CircleUserRound, AtSign, PhoneCall, WalletCards, Timer, Minus, Plus, Trash2, X, Store } from 'lucide-react';
import { selectCartItems, removeFromCart, updateQuantity, isStorefrontItem } from '../store/cartSlice';
import { bookingsApi, stripeHostedUrl } from '../api/client';
import { formatPrice } from '../utils/constants';
import { methodNeedsAddress } from '../utils/shipping';
import { sellerOf, groupBySeller, saveOrderSnapshot } from '../utils/orderSellers';
import { buyerFee } from '../utils/buyerFee';
import SmartImage from '../components/SmartImage';
import { ApplePayMark, PayPalMark, VisaMark, MastercardMark } from '../components/PaymentBrands';

/**
 * Basket checkout.
 *
 * <h3>There is no payment-method picker</h3>
 * There used to be one, and it was theatre. Whatever you chose, `placeOrder` created the
 * bookings and handed you to Stripe Checkout, which then asked you to pick a payment method
 * again — the earlier choice was never sent anywhere and could not be honoured. Two costs to
 * that: a screen of decisions that changed nothing, and a summary line reading "Paying with
 * PayPal" next to a button that might well take a card. Stripe owns that choice, so the page
 * now says so and shows which methods are waiting on the next screen instead of pretending
 * to collect one.
 *
 * <h3>Shape</h3>
 * What is left is one short form and a receipt, so the page is built as exactly that: details
 * on the left, a summary that stays in view beside them, and a single button whose label
 * names what actually happens next. The old numbered steps went with the picker — numbering
 * a list of one is noise.
 */
export default function Checkout() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const items = useSelector(selectCartItems);

  // Storefront products carry a synthetic "shop:<shopId>:<productId>" id — they are not
  // marketplace listings, and the bookings endpoint cannot charge for them. They used to be
  // filtered out of the payment silently while still counting toward the total on this page,
  // so a buyer was quoted one figure, charged a smaller one, and had the basket emptied of
  // items nobody had ordered or taken money for. They are separated here instead, so the
  // summary only ever promises what the next screen actually charges.
  const [selectedCurrency, setSelectedCurrency] = useState('');
  // Marketplace listings and shop products are paid for together, in one Stripe payment,
  // exactly as the app does (POST /bookings/checkout/cart). Shop products used to be split
  // off here and sent to a separate one-product checkout each.
  const currencies = [...new Set(items.map((i) => i.currency || 'PLN'))];
  const currency = currencies.includes(selectedCurrency) ? selectedCurrency : currencies[0] || 'PLN';
  const bookableItems = items.filter((i) => (i.currency || 'PLN') === currency);

  // Same arithmetic as the cart selectors, over the payable lines only: price (or the
  // negotiated one) per unit, and postage once per line rather than per unit.
  const subtotal = bookableItems.reduce((acc, i) => acc + i.price * i.quantity, 0);
  // Postage is a separate line rather than folded into the subtotal, and is added once per
  // item in the basket rather than per unit — the same arithmetic the server does when it
  // builds the Stripe session, so this page cannot promise a total the charge contradicts.
  const shipping = bookableItems.reduce((acc, i) => acc + (Number(i.shippingPrice) || 0), 0);
  const protection = buyerFee(bookableItems.map((i) => i.price * i.quantity));
  const total = subtotal + shipping + protection;

  const [customer, setCustomer] = useState({ fullName: '', email: '', phone: '', address: '' });
  // Answers to the sellers' own checkout questions, keyed listingId -> prompt -> answer.
  // Keyed by listing because one basket can hold several sellers, each asking their own
  // things — and each must only ever receive the answers to their own.
  const [answers, setAnswers] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);


  // Every seller-set prompt across the basket, with the line that asked it. `checkoutFields`
  // is newline-separated free text in the seller's own words.
  const sellerQuestions = bookableItems.flatMap((item) => {
    const prompts = String(item.checkoutFields || '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    return prompts.map((prompt) => ({ listingId: item.listingId, title: item.title, prompt }));
  });

  const setAnswer = (listingId, prompt, value) =>
    setAnswers((a) => ({ ...a, [listingId]: { ...(a[listingId] || {}), [prompt]: value } }));

  // A seller asking for something needs an answer — a blank one is the same as not asking.
  const unanswered = sellerQuestions.filter(
    (q) => !String(answers[q.listingId]?.[q.prompt] || '').trim());

  // Only asked for when something in the basket is actually being sent somewhere. A haircut
  // and a collection order have no address, and demanding one costs the sale.
  const needsAddress = bookableItems.some((item) => methodNeedsAddress(item.shippingMethod));

  // The basket split by who is selling, so every line says exactly which shop or person it
  // comes from — each group is a separate order with its own seller, delivery and questions.
  const sellerGroups = groupBySeller(bookableItems);

  if (items.length === 0) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="text-center space-y-4">
          <ShoppingBasket className="w-16 h-16 mx-auto text-gray-700" />
          <h2 className="text-2xl font-black text-white tracking-tight">Your cart is empty</h2>
          <Link to="/explore" className="px-8 py-3 rounded-2xl bg-[#CDFF00] text-black font-black text-sm tracking-widest inline-block">
            Browse Listings
</Link>
        </div>
      </div>
    );
  }

  const placeOrder = async () => {
    if (!canSubmit) return;
    setLoading(true);
    setError(null);
    try {
      // One request creates a booking per listing line and an order per shop, and returns a
      // SINGLE Stripe Checkout URL covering all of them: one redirect, one card charge,
      // however many sellers and shops.
      const listings = bookableItems.filter((i) => !isStorefrontItem(i)).map((item) => ({
        listingId: item.listingId,
        ...(item.bookingId ? { bookingId: item.bookingId } : {}),
        quantity: item.quantity ?? 1,
      }));
      const shops = Object.values(bookableItems.filter(isStorefrontItem).reduce((acc, item) => {
        const [, shopId, productId] = String(item.listingId).split(':');
        (acc[shopId] ||= { shopId, items: [] }).items.push({ productId: item.productId || productId, quantity: item.quantity ?? 1 });
        return acc;
      }, {}));
      const { data } = await bookingsApi.checkoutCart({
        listings,
        shops,
        // Carried onto every booking and order this creates, so each seller can reach the buyer.
        customer: {
          name: customer.fullName,
          fullName: customer.fullName,
          email: customer.email,
          phone: customer.phone,
          address: customer.address,
          answers,
        },
        notes: customer.address ? `Delivery address: ${customer.address}` : '',
      });

      // The bookings now exist, so those lines have done their job — dropping them here
      // stops a back-button press from ordering them twice. If the buyer abandons Stripe,
      // the orders are still payable from their dashboard. Anything not ordered stays in
      // the basket: clearing the lot used to throw away storefront items that had never
      // been sent anywhere, so they vanished without ever being bought.
      const paymentUrl = data.url ? stripeHostedUrl(data.url, 'checkout') : null;
      if (!paymentUrl && !data.awaitingApproval?.length) {
        throw new Error('Checkout did not return a payment link or orders awaiting approval. Your cart has been kept.');
      }
      // Stripe's return is a full page load with nothing but a session id, so the
      // confirmation page reads what was ordered — and from whom — from this snapshot.
      const summary = {
        items: bookableItems, subtotal, shipping, protection, total, currency,
        customer: { fullName: customer.fullName, email: customer.email, address: needsAddress ? customer.address : '' },
        awaitingApproval: data.awaitingApproval || [],
      };
      saveOrderSnapshot(summary);
      bookableItems.forEach((item) => dispatch(removeFromCart(item.listingId)));

      if (paymentUrl) {
        // Hand off to Stripe's hosted page. Stripe returns the buyer to
        // /checkout/confirmation?payment=success afterwards.
        window.location.assign(paymentUrl);
        return;
      }

      // Nothing was instantly purchasable — every item needs its seller to accept first,
      // so there is no payment to make yet. Say so instead of implying a completed sale.
      navigate('/checkout/confirmation', { state: summary });
    } catch (e) {
      setError(e.response?.data?.error || e.response?.data?.message || e.message
        || 'Failed to place order. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email.trim());
  const canSubmit = !loading && bookableItems.length > 0
    && customer.fullName.trim()
    && validEmail
    && (!needsAddress || customer.address.trim())
    && unanswered.length === 0;

  // Names the specific blocker so a disabled pay button is never a mystery.
  const missing = [
    !customer.fullName.trim() && 'name',
    !validEmail && 'valid email address',
    needsAddress && !customer.address.trim() && 'delivery address',
    unanswered.length > 0 && (unanswered.length === 1
      ? `an answer to "${unanswered[0].prompt}"`
      : `answers to ${unanswered.length} seller questions`),
  ].filter(Boolean).join(', ');

  const field = (key, placeholder, type, Icon, autoComplete) => (
    <div className="relative">
      <Icon className="w-4 h-4 text-gray-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input
        type={type}
        value={customer[key]}
        onChange={(e) => setCustomer((c) => ({ ...c, [key]: e.target.value }))}
        placeholder={placeholder}
        autoComplete={autoComplete}
        className="w-full rounded-xl bg-black/40 border border-white/10 pl-10 pr-4 py-3 text-sm text-white placeholder-gray-600 outline-none focus:border-[#CDFF00]/60 focus:bg-black/60 transition-colors"
      />
    </div>
  );

  return (
    <div className="min-h-screen text-white pt-4 pb-10">
      <div className="max-w-5xl mx-auto px-4 sm:px-6">
        <Link
          to="/explore"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-400 hover:text-white transition-colors mb-4"
        >
          <MoveLeft className="w-3.5 h-3.5" /> Back to Explore
</Link>

        <Motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}>
          {/* ── Header. The two-step rail replaces the old numbered sections: payment is a
                 real step, it just happens on Stripe rather than here, and showing it stops
                 the redirect feeling like the page threw you somewhere unexpected. ── */}
          <div className="text-center mb-6">
            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">Checkout</h1>
            <div className="mt-3 inline-flex items-center gap-2 sm:gap-3 text-[10px] font-black tracking-widest">
              <span className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#CDFF00] text-black">
                <span className="w-4 h-4 rounded-full bg-black/20 flex items-center justify-center text-[9px]">1</span>
                Your details
</span>
              <span className="w-4 sm:w-6 h-px bg-white/20" />
              <span className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/5 border border-white/10 text-gray-400">
                <span className="w-4 h-4 rounded-full bg-white/10 flex items-center justify-center text-[9px]">2</span>
                Pay on Stripe
</span>
            </div>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-xl border border-red-500/30 bg-red-500/10 text-red-400 text-xs font-bold">
              {error}
            </div>
          )}

          {currencies.length > 1 && (
            <label className="block mb-4 text-sm text-gray-300">
              Choose a currency to check out. Other items stay in your cart.
              <select value={currency} onChange={(event) => setSelectedCurrency(event.target.value)} className="ml-3 rounded bg-[#111] p-2">
                {currencies.map((code) => <option key={code} value={code}>{code}</option>)}
              </select>
            </label>
          )}
          {bookableItems.length > 0 && <div className="grid grid-cols-1 lg:grid-cols-[1fr_0.85fr] gap-4">
            {/* ── Left: the only thing this page actually collects ── */}
            <div className="space-y-4">
              <section className="rounded-2xl border border-white/10 bg-[#0E0E0E] p-5">
                <h2 className="text-xs font-black text-white tracking-widest mb-1">Your details</h2>
                <p className="text-[11px] text-gray-500 mb-4">
                  Sent to the seller so they can fulfil and contact you about the order.
                </p>
                <div className="space-y-2.5">
                  {field('fullName', 'Full name', 'text', CircleUserRound, 'name')}
                  {field('email', 'Email address', 'email', AtSign, 'email')}
                  {/* No longer optional. A seller with only an email has no way to reach
                      someone about a delivery happening today, which is exactly when it
                      matters — and a courier needs a number for the label. */}
                  {field('phone', 'Phone number', 'tel', PhoneCall, 'tel')}
                </div>
              </section>

              {/* Asked for only when something in the basket is actually being sent. A
                  haircut and a collection order have no address, and demanding one there
                  costs the sale for nothing. */}
              {needsAddress && (
                <section className="rounded-2xl border border-white/10 bg-[#0E0E0E] p-5">
                  <h2 className="text-xs font-black text-white tracking-widest mb-1">Delivery address</h2>
                  <p className="text-[11px] text-gray-500 mb-4">Where the courier should take it.</p>
                  <textarea
                    rows={3}
                    value={customer.address}
                    onChange={(e) => setCustomer((c) => ({ ...c, address: e.target.value }))}
                    autoComplete="street-address"
                    placeholder={'Street and number\nPostcode and city'}
                    className="w-full rounded-xl bg-black/40 border border-white/10 px-4 py-3 text-sm text-white placeholder-gray-600 outline-none focus:border-[#CDFF00]/60 focus:bg-black/60 transition-colors resize-none"
                  />
                </section>
              )}

              {/* What the sellers themselves said they need. Grouped by the line that asked,
                  because in a multi-seller basket "what size?" is meaningless without knowing
                  which item it is about. */}
              {sellerQuestions.length > 0 && (
                <section className="rounded-2xl border border-[#CDFF00]/25 bg-[#CDFF00]/[0.04] p-5">
                  <h2 className="text-xs font-black text-white tracking-widest mb-1">
                    The seller needs to know
                  </h2>
                  <p className="text-[11px] text-gray-500 mb-4">
                    Asked here so your order can be started straight away, rather than waiting
                    on a message after you've paid.
                  </p>
                  <div className="space-y-4">
                    {bookableItems
                      .filter((item) => sellerQuestions.some((q) => q.listingId === item.listingId))
                      .map((item) => (
                        <div key={item.listingId} className="space-y-2.5">
                          <p className="text-[10px] font-black tracking-widest text-gray-500 truncate">
                            For &ldquo;{item.title}&rdquo; · asked by {sellerOf(item).name}
                          </p>
                          {sellerQuestions
                            .filter((q) => q.listingId === item.listingId)
                            .map((q) => (
                              <div key={q.prompt}>
                                <label className="block text-[11px] font-semibold text-gray-300 mb-1.5">
                                  {q.prompt}
                                </label>
                                <input
                                  type="text"
                                  value={answers[q.listingId]?.[q.prompt] || ''}
                                  onChange={(e) => setAnswer(q.listingId, q.prompt, e.target.value)}
                                  placeholder="Your answer"
                                  className="w-full rounded-xl bg-black/40 border border-white/10 px-4 py-3 text-sm text-white placeholder-gray-600 outline-none focus:border-[#CDFF00]/60 focus:bg-black/60 transition-colors"
                                />
                              </div>
                            ))}
                        </div>
                      ))}
                  </div>
                </section>
              )}

              {/* Where the payment picker used to be. It states what the next screen does
                  rather than asking for a choice this page cannot act on. */}
              <section className="rounded-2xl border border-white/10 bg-[#0E0E0E] p-5">
                <div className="flex items-start gap-3">
                  <span className="w-9 h-9 rounded-xl bg-[#CDFF00]/10 border border-[#CDFF00]/25 flex items-center justify-center shrink-0">
                    <WalletCards className="w-4 h-4 text-[#CDFF00]" />
</span>
                  <div className="min-w-0">
                    <h2 className="text-xs font-black text-white tracking-widest">Payment</h2>
                    <p className="text-[11px] text-gray-400 mt-1.5 leading-relaxed">
                      You&apos;ll choose how to pay on Stripe&apos;s secure page — card, Apple&nbsp;Pay,
                      Google&nbsp;Pay, BLIK or PayPal, depending on what&apos;s available for your
                      basket. Your card details never touch HustleSpace.
                    </p>
                    <div className="mt-3 flex items-center gap-2 opacity-80">
                      <span className="h-6 px-1.5 rounded bg-white flex items-center"><VisaMark className="h-3 w-auto" /></span>
                      <span className="h-6 px-1.5 rounded bg-white flex items-center"><MastercardMark className="h-3.5 w-auto" /></span>
                      <span className="h-6 px-1.5 rounded bg-white flex items-center"><ApplePayMark className="h-3.5 w-auto" /></span>
                      <span className="h-6 px-1.5 rounded bg-white flex items-center"><PayPalMark className="h-3 w-auto" /></span>
                    </div>
                  </div>
                </div>
              </section>

              {/* A basket can mix goods (charged now) with services (charged after the seller
                  accepts). Saying so here stops a part-charged order looking like a fault. */}
              <section className="rounded-2xl border border-white/10 bg-black/30 p-4">
                <div className="flex items-start gap-2.5">
                  <Timer className="w-3.5 h-3.5 text-gray-500 shrink-0 mt-0.5" />
                  <p className="text-[11px] text-gray-500 leading-relaxed">
                    Goods are paid for now. Anything that needs the seller to accept first
                    isn&apos;t charged yet — you&apos;ll be notified when it&apos;s approved,
                    and can pay it from your dashboard.
                  </p>
                </div>
              </section>
            </div>

            {/* ── Right: the receipt, in view while the form is filled ── */}
            <aside className="rounded-2xl border border-white/10 bg-[#0E0E0E] p-5 h-fit lg:sticky lg:top-20">
              <div className="flex items-baseline justify-between mb-3">
                <h2 className="text-xs font-black text-white tracking-widest">Order summary</h2>
                <span className="text-[10px] font-bold text-gray-500">
                  {bookableItems.length} item{bookableItems.length === 1 ? '' : 's'}
</span>
              </div>

              <div className="space-y-3 mb-4 max-h-[420px] overflow-y-auto scrollbar-hide pr-0.5">
                {sellerGroups.map((group) => {
                  const SellerIcon = group.isShop ? Store : CircleUserRound;
                  return (
                <section key={group.key} className="rounded-xl border border-white/10 bg-black/30 overflow-hidden" aria-label={`Sold by ${group.name}`}>
                  <header className="flex items-center gap-2 px-3 py-2 border-b border-white/5 bg-white/[0.02]">
                    <SellerIcon className="w-3.5 h-3.5 text-[#CDFF00] shrink-0" />
                    <p className="min-w-0 flex-1 truncate text-[11px] text-gray-400">
                      {group.isShop ? 'Sold by shop ' : 'Sold by '}
                      {group.href
                        ? <Link to={group.href} className="font-bold text-white hover:underline">{group.name}</Link>
                        : <span className="font-bold text-white">{group.name}</span>}
                    </p>
                  </header>
                  <div className="p-1.5 space-y-1.5">
                <AnimatePresence>
                  {group.items.map((item) => (
                    <Motion.div
                      key={item.listingId}
                      layout
                      className="flex items-center gap-3 p-2 rounded-lg bg-black/40"
                    >
                      <div className="w-10 h-10 rounded-lg overflow-hidden bg-gray-800 shrink-0 flex items-center justify-center">
                        {item.emoji ? (
                          <span className="text-lg">{item.emoji}</span>
                        ) : (
                          <SmartImage
                            src={item.image}
                            alt={item.title}
                            fallbackIcon={ShoppingBasket}
                            className="w-full h-full object-cover"
                          />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-white font-bold text-sm truncate">{item.title}</p>
                        {/* Quantity can change until the buyer heads to payment; an agreed offer keeps its own. */}
                        {item.bookingId ? (
                          <p className="text-gray-400 text-xs mt-0.5">Qty {item.quantity}</p>
                        ) : (
                          <div className="mt-1.5 inline-flex items-center rounded-full border border-white/15" role="group" aria-label={`Quantity of ${item.title}`}>
                            <button type="button" disabled={loading}
                              onClick={() => (item.quantity > 1 ? dispatch(updateQuantity({ listingId: item.listingId, quantity: item.quantity - 1 })) : dispatch(removeFromCart(item.listingId)))}
                              aria-label={item.quantity > 1 ? 'Decrease quantity' : `Remove ${item.title}`}
                              className="grid place-items-center w-9 h-9 rounded-full hover:bg-white/10 disabled:opacity-40">
                              {item.quantity > 1 ? <Minus className="w-3.5 h-3.5" /> : <Trash2 className="w-3.5 h-3.5 text-red-400" />}
                            </button>
                            <span className="min-w-6 text-center text-sm font-bold tabular-nums">{item.quantity}</span>
                            <button type="button" disabled={loading || item.quantity >= 99}
                              onClick={() => dispatch(updateQuantity({ listingId: item.listingId, quantity: item.quantity + 1 }))}
                              aria-label="Increase quantity"
                              className="grid place-items-center w-9 h-9 rounded-full hover:bg-white/10 disabled:opacity-40">
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <p className="text-white font-black text-sm">
                          {formatPrice(item.price * item.quantity, item.currency)}
                        </p>
                        <button type="button" disabled={loading} onClick={() => dispatch(removeFromCart(item.listingId))}
                          aria-label={`Remove ${item.title} from checkout`}
                          className="inline-flex items-center gap-1 min-h-8 px-1 text-xs font-semibold text-gray-400 hover:text-red-400 disabled:opacity-40">
                          <X className="w-3.5 h-3.5" /> Remove
                        </button>
                      </div>
                    </Motion.div>
                  ))}
                </AnimatePresence>
                  </div>
                </section>
                  );
                })}
              </div>

              <div className="border-t border-white/10 pt-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-400">Subtotal</span>
                  <span className="text-white font-bold">{formatPrice(subtotal, currency)}</span>
                </div>
                {/* Shown even at zero: free delivery is worth saying out loud, and a basket
                    that silently omits the line reads as one that might add it later. */}
                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-400">Delivery</span>
                  <span className={shipping > 0 ? 'text-white font-bold' : 'text-[#CDFF00] font-bold'}>
                    {shipping > 0 ? formatPrice(shipping, currency) : 'Free'}
</span>
                </div>
                {protection > 0 && (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-gray-400" title="Your money is held until you confirm your order arrived, and you can report a problem.">Buyer protection</span>
                    <span className="text-white font-bold">{formatPrice(protection, currency)}</span>
                  </div>
                )}
                {/* The "Paying with" row went with the picker — it named a choice that was
                    never sent to Stripe and could not be honoured. */}
                <div className="flex items-center justify-between pt-2.5 border-t border-white/5">
                  <span className="text-white font-black tracking-widest text-xs">Total</span>
                  <span className="text-[#CDFF00] text-2xl font-black">{formatPrice(total, currency)}</span>
                </div>
                <p className="text-[10px] text-gray-500 leading-relaxed">
                  This is the final amount. Nothing is added at the next step.
                  {protection > 0 && ' Buyer protection (5% + 1 zł) holds your money until you confirm your order arrived, and lets you report a problem.'}
                </p>
              </div>

              {missing && (
                <p className="mt-4 -mb-1 text-[11px] font-bold text-gray-400">
                  Add your {missing} to continue.
                </p>
              )}

              {/* Labelled for what it does. "Place order" implied this page completed the
                  purchase, when it hands off to Stripe. */}
              <button
                type="button"
                onClick={placeOrder}
                disabled={!canSubmit}
                className="mt-4 w-full py-3.5 rounded-xl bg-[#CDFF00] text-black font-black text-xs tracking-widest flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-110 active:scale-95 transition-all shadow-[0_8px_24px_rgba(205,255,0,0.22)]"
              >
                {loading ? (
                  <>
                    <span className="w-4 h-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />
                    Taking you to Stripe…
                  </>
                ) : (
                  <>Continue to payment</>
                )}
</button>

              <div className="mt-3 flex items-center justify-center gap-1.5 text-[10px] font-bold text-gray-500">
                <LockKeyhole className="w-3 h-3" /> Encrypted checkout powered by Stripe
              </div>

              <div className="mt-3 p-3 rounded-xl bg-black/40 border border-white/5">
                <div className="flex items-center gap-1.5 text-[#CDFF00] text-[10px] font-black tracking-widest">
                  <ShieldPlus className="w-3.5 h-3.5" /> Buyer protection
                </div>
                <p className="text-[11px] text-gray-500 mt-1.5 leading-relaxed">
                  Money is held by HustleSpace and only released to the seller once your order
                  is marked complete.
                </p>
              </div>
            </aside>
          </div>}
        </Motion.div>
      </div>
    </div>
  );
}
