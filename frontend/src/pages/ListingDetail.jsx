import { useParams, Link, useNavigate } from 'react-router-dom';
import { motion as Motion } from "framer-motion";
import { LISTING_TYPES, formatPrice } from '../utils/constants';
import { Navigation, ShieldCheck, MessagesSquare, ShieldPlus, BaggageClaim, MoveLeft, Sparkle, ThumbsUp, Forward, Box, CircleCheck, BadgeDollarSign, CirclePlus, CalendarRange, TicketCheck, CircleMinus, Images as ImageIcon, SendHorizontal, Recycle, QrCode, Luggage, Banknote, MessageCircle, Clock3, ChevronRight, CalendarClock } from 'lucide-react';
import SwapOfferModal from '../components/SwapOfferModal';
import { useState, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { listingsApi, usersApi, bookingsApi, availabilityApi, feedApi, ticketsApi } from '../api/client';
import { ReportButton, TraderNotice } from '../components/TrustWidgets';
import { addToCart, closeCart, selectCartItems } from '../store/cartSlice';
import { selectUser } from '../store/authSlice';
import { useToast } from '../context/ToastContext';
import ShareModal from '../components/ShareModal';
import DistanceBadge from '../components/DistanceBadge';
import ListingGallery from '../components/ListingGallery';
import SmartImage from '../components/SmartImage';
import { coverImage, mediaList } from '../utils/media';
import { describeMethod } from '../utils/shipping';
import { uploadUrl } from '../config';
import { SERVICE_TYPES, readServices, formatDuration } from '../utils/services';
import BuyerProtectionInfo from '../components/BuyerProtectionInfo';

export default function ListingDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const currentUser = useSelector(selectUser);
  const cartItems = useSelector(selectCartItems);
  const { showToast: globalToast } = useToast();

  const [listing, setListing] = useState(null);
  const [seller, setSeller] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [addedToCart, setAddedToCart] = useState(false);
  const [saved, setSaved] = useState(() => {
    try { return (JSON.parse(localStorage.getItem('hustleup_saved')) || []).includes(id); }
    catch { return false; }
  });

  // HAIR_BEAUTY/SKILL: seller-defined appointment slots
  const [slots, setSlots] = useState([]);
  // How the buyer pays for an appointment: card now, card after the appointment, or cash.
  const [payMethod, setPayMethod] = useState('IN_APP');
  const [prefDate, setPrefDate] = useState('');
  const [prefTime, setPrefTime] = useState('');
  const [selectedSlotId, setSelectedSlotId] = useState(null);
  const [slotBooking, setSlotBooking] = useState(false);
  const [swapOpen, setSwapOpen] = useState(false);
  // Which item on a service listing's menu the buyer is booking, by name — the server prices
  // the booking from the listing's own menu, never from a number the page sends.
  const [selectedService, setSelectedService] = useState(null);
  // No open slots: the buyer asks for a time instead, and the seller confirms.
  const [requesting, setRequesting] = useState(false);

  // EVENT: ticket purchase + event update posts
  const [ticketQty, setTicketQty] = useState(1);
  const [ticketLoading, setTicketLoading] = useState(false);

  // LUGGAGE: kg picker, mirrors the ticket quantity stepper above
  const [kgQty, setKgQty] = useState(1);
  const [luggageLoading, setLuggageLoading] = useState(false);

  // RENTAL: only used when the agent opted into taking payment here rather than enquiries
  const [rentalLoading, setRentalLoading] = useState(false);
  // Tickets the viewer already holds for this event. Drives the "you're going" panel, so a
  // buyer who has already booked sees their ticket instead of being sold to again.
  const [myTickets, setMyTickets] = useState([]);
  const [eventUpdates, setEventUpdates] = useState([]);
  const [updateText, setUpdateText] = useState('');
  const [updateImage, setUpdateImage] = useState(null);
  const [updateImagePreview, setUpdateImagePreview] = useState('');
  const [postingUpdate, setPostingUpdate] = useState(false);

  const inCart = cartItems.some((i) => i.listingId === id);

  useEffect(() => {
    setLoading(true);
    try { setSaved((JSON.parse(localStorage.getItem('hustleup_saved')) || []).includes(id)); } catch { /* Saved items are optional when browser storage is unavailable. */ }
    listingsApi.getById(id)
      .then((r) => {
        const data = r.data;
        setListing(data);
        setSelectedService(readServices(data.meta)[0]?.name || null);
        if (data.sellerId) {
          usersApi.getProfile(data.sellerId).then((u) => setSeller(u.data)).catch(() => {});
        }
        if (SERVICE_TYPES.includes(data.listingType)) {
          availabilityApi.listByListing(id).then((r2) => setSlots(r2.data)).catch(() => setSlots([]));
        } else if (data.listingType === 'EVENT') {
          feedApi.getByListing(id).then((r2) => setEventUpdates(r2.data)).catch(() => setEventUpdates([]));
          // 401s for a logged-out visitor, which is fine — they have no tickets to show.
          ticketsApi.forEventMine(id).then((r2) => setMyTickets(r2.data)).catch(() => setMyTickets([]));
        }
      })
      .catch(() => setError('Listing not found or unavailable.'))
      .finally(() => setLoading(false));
  }, [id]);

  // Delegates to the shared app-wide toast (bottom-of-screen, always above the navbar)
  // instead of a local page toast — the old local one rendered at the top of the page
  // with a lower z-index than the navbar, so it was invisible behind the nav bar.
  const showToast = (msg, type = 'success') => globalToast(msg, type);

  const toggleSave = () => {
    let ids;
    try { ids = JSON.parse(localStorage.getItem('hustleup_saved')) || []; } catch { ids = []; }
    const next = saved ? ids.filter((x) => x !== id) : [...new Set([...ids, id])];
    localStorage.setItem('hustleup_saved', JSON.stringify(next));
    setSaved(!saved);
    showToast(saved ? 'Removed from saved' : 'Saved!');
  };

  const [shareOpen, setShareOpen] = useState(false);

  const handleAddToCart = () => {
    if (!listing) return;
    dispatch(addToCart({
      listingId: listing.id, documentName: listing.documentName,
      title: listing.title,
      price: Number(listing.price),
      currency: listing.currency || 'PLN',
      // coverImage, not mediaUrls[0]: if the seller led with a video clip the cart row would
      // otherwise try to render it as an <img> and show nothing.
      image: coverImage(listing),
      sellerId: listing.sellerId,
      sellerName: listing.sellerName || seller?.fullName || 'Seller',
      // Delivery travels with the line in its charge currency, so the cart
      // can show postage before checkout rather than after payment.
      shippingMethod: listing.shippingMethod,
      shippingPrice: Number(listing.shippingPrice) || 0,
      // What this seller asks a buyer at checkout. Carried on the line so the checkout
      // can put the questions in front of them without re-fetching every listing.
      checkoutFields: listing.checkoutFields,
    }));
    setAddedToCart(true);
    showToast('Added to cart!');
    setTimeout(() => setAddedToCart(false), 2000);
  };

  /**
   * Opens a chat with the seller about this listing. The Booking is not created until the
   * buyer names a price in the chat's offer strip (submitOffer in DirectMessages.jsx); this
   * hands that strip the listing to negotiate over. Restored: it went missing with the
   * appointment booking change, leaving "Negotiable" listings with no way to negotiate.
   */
  const handleNegotiate = () => {
    if (!listing) return;
    if (!currentUser) { navigate('/login'); return; }
    navigate(`/dm/${listing.sellerId}`, {
      state: {
        listing: { id: listing.id, title: listing.title, price: listing.price, currency: listing.currency, mediaUrls: listing.mediaUrls },
        prefillMessage: `Hi! I'm interested in "${listing.title}" (${formatPrice(listing.price, listing.currency)}). Can we negotiate?`,
      },
    });
  };

  const handleBookSlot = async () => {
    if (!selectedSlotId) return;
    setSlotBooking(true);
    try {
      // Booking the slot and paying for it are one action to the buyer, so they are one
      // action here. This used to stop at "Slot booked — check your dashboard", which asked
      // someone who had just decided to buy to go and find the thing they had decided to buy
      // in a list, and press a second button. Every step between deciding and paying is a
      // step a buyer can leave through, and the seller carries the cost of that.
      const booking = await bookingsApi.create({
        listingId: listing.id, documentName: listing.documentName,
        availabilitySlotId: selectedSlotId,
        paymentMethod: payMethod,
        ...(selectedService ? { service: selectedService } : {}),
      });
      setSlots((prev) => prev.map((s) => (s.id === selectedSlotId ? { ...s, booked: true } : s)));
      setSelectedSlotId(null);

      const bookingId = booking.data?.id;
      if (payMethod !== 'IN_APP') {
        showToast(payMethod === 'CASH'
          ? 'Appointment booked. Pay the seller in cash when you arrive.'
          : 'Appointment booked. You will pay in the app after your appointment.');
        return;
      }
      if (bookingId) {
        const session = await bookingsApi.checkoutSession(bookingId);
        const url = session.data?.checkoutUrl || session.data?.url;
        if (url) {
          window.location.href = url;  // hand off to Stripe
          return;
        }
      }
      // The slot is genuinely held either way, so the fallback says so rather than implying
      // the booking failed — the buyer can still pay from the dashboard.
      showToast('Slot booked — finish payment from your dashboard.');
    } catch (e) {
      showToast(e.response?.data?.error || 'Could not book that slot', 'error');
    } finally {
      setSlotBooking(false);
    }
  };

  /**
   * A service with no open slots: send the seller a booking request for the chosen service
   * and, if given, a preferred time. Nothing is charged until they accept — a haircut is not
   * a parcel, and putting it through a cart and "Buy now" is what made a barber's listing
   * read like a product.
   */
  const handleRequestAppointment = async () => {
    if (!listing) return;
    if (!currentUser) { navigate('/login'); return; }
    setRequesting(true);
    try {
      const when = prefDate ? `${prefDate}T${prefTime || '12:00'}` : '';
      await bookingsApi.create({
        listingId: listing.id, documentName: listing.documentName,
        paymentMethod: payMethod,
        ...(selectedService ? { service: selectedService } : {}),
        ...(when ? { scheduledAt: when } : {}),
      });
      setPrefDate(''); setPrefTime('');
      showToast('Request sent — the seller will confirm your time. Nothing is charged until then.');
    } catch (e) {
      showToast(e.response?.data?.error || e.response?.data?.message || 'Could not send the request', 'error');
    } finally {
      setRequesting(false);
    }
  };

  const handleBuyTickets = async () => {
    if (!listing) return;
    setTicketLoading(true);
    try {
      const booking = await bookingsApi.create({ listingId: listing.id, documentName: listing.documentName, quantity: ticketQty });

      // Straight to payment. Tickets are minted when the money lands, not when the booking
      // is made — a ticket that admits someone at the door has to mean they paid, and this
      // used to hand one over the instant they clicked buy.
      const bookingId = booking.data?.id;
      if (bookingId) {
        const session = await bookingsApi.checkoutSession(bookingId);
        const url = session.data?.checkoutUrl || session.data?.url;
        if (url) {
          window.location.href = url;
          return;
        }
      }

      // A free event has nothing to charge, so it arrives paid and the tickets already exist.
      const res = await ticketsApi.forEventMine(listing.id);
      setMyTickets(res.data);
      if (res.data?.length) {
        showToast(`${ticketQty} ticket${ticketQty > 1 ? 's' : ''} confirmed — your QR is ready.`);
      } else {
        showToast('Reserved — finish payment from your dashboard to get your tickets.');
      }
      setTicketQty(1);
    } catch (e) {
      showToast(e.response?.data?.error || 'Could not complete ticket purchase', 'error');
    } finally {
      setTicketLoading(false);
    }
  };

  /** Buying kg of carrying space — same shape as handleBuyTickets, quantity is kilograms. */
  const handleBuyLuggage = async () => {
    if (!listing) return;
    setLuggageLoading(true);
    try {
      const booking = await bookingsApi.create({ listingId: listing.id, documentName: listing.documentName, quantity: kgQty });
      const bookingId = booking.data?.id;
      if (bookingId) {
        const session = await bookingsApi.checkoutSession(bookingId);
        const url = session.data?.checkoutUrl || session.data?.url;
        if (url) {
          window.location.href = url;
          return;
        }
      }
      showToast(`${kgQty}kg booked — finish payment from your dashboard.`);
      setKgQty(1);
    } catch (e) {
      showToast(e.response?.data?.error || 'Could not book that luggage space', 'error');
    } finally {
      setLuggageLoading(false);
    }
  };

  /**
   * A RENTAL listing the agent opted to take payment on directly — deposit, first month's
   * rent and agent fee are charged now, same instant-purchase shape as buying a ticket.
   */
  const handlePayRental = async () => {
    if (!listing) return;
    setRentalLoading(true);
    try {
      const booking = await bookingsApi.create({ listingId: listing.id });
      const bookingId = booking.data?.id;
      if (bookingId) {
        const session = await bookingsApi.checkoutSession(bookingId);
        const url = session.data?.checkoutUrl || session.data?.url;
        if (url) {
          window.location.href = url;
          return;
        }
      }
      showToast('Booked — finish payment from your dashboard.');
    } catch (e) {
      showToast(e.response?.data?.error || 'Could not book this room', 'error');
    } finally {
      setRentalLoading(false);
    }
  };

  /**
   * The default for a RENTAL listing: no charge, just interest — same DM-first flow as
   * "Negotiate via DM" on any other listing, with a prefill naming the terms so the agent
   * doesn't have to ask what the buyer already saw on the page.
   */
  const handleRentalEnquiry = () => {
    if (!listing) return;
    const terms = [`rent ${formatPrice(listing.price, listing.currency)}/mo`];
    if (Number(listing.depositAmount) > 0) terms.push(`deposit ${formatPrice(listing.depositAmount, listing.currency)}`);
    if (Number(listing.agentFeeAmount) > 0) terms.push(`agent fee ${formatPrice(listing.agentFeeAmount, listing.currency)}`);
    navigate(`/dm/${listing.sellerId}`, {
      state: {
        listing: {
          id: listing.id, title: listing.title, price: listing.price, currency: listing.currency,
          mediaUrls: listing.mediaUrls,
        },
        prefillMessage: `Hi! I'm interested in "${listing.title}" (${terms.join(', ')}). Is it still available?`,
        // Tags the next message sent from this thread as an ENQUIRY rather than plain
        // TEXT, so it renders tagged and highlighted for the seller — see DirectMessages'
        // listingContext.isEnquiry.
        isEnquiry: true,
      },
    });
  };

  const handleUpdateImage = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUpdateImage(file);
    setUpdateImagePreview(URL.createObjectURL(file));
  };

  const handlePostUpdate = async () => {
    if (!updateText.trim() && !updateImage) return;
    setPostingUpdate(true);
    try {
      const fd = new FormData();
      fd.append('content', updateText.trim());
      fd.append('linkedListingId', listing.id);
      if (updateImage) fd.append('media', updateImage);
      const res = await feedApi.createPost(fd);
      setEventUpdates((prev) => [res.data, ...prev]);
      setUpdateText('');
      setUpdateImage(null);
      setUpdateImagePreview('');
      showToast('Update posted!');
    } catch {
      showToast('Could not post update', 'error');
    } finally {
      setPostingUpdate(false);
    }
  };

  const handleBuyNow = () => {
    if (!listing) return;
    dispatch(addToCart({
      listingId: listing.id, documentName: listing.documentName,
      title: listing.title,
      price: Number(listing.price),
      currency: listing.currency || 'PLN',
      // coverImage, not mediaUrls[0]: if the seller led with a video clip the cart row would
      // otherwise try to render it as an <img> and show nothing.
      image: coverImage(listing),
      sellerId: listing.sellerId,
      sellerName: listing.sellerName || seller?.fullName || 'Seller',
      // Delivery travels with the line in its charge currency, so the cart
      // can show postage before checkout rather than after payment.
      shippingMethod: listing.shippingMethod,
      shippingPrice: Number(listing.shippingPrice) || 0,
      // What this seller asks a buyer at checkout. Carried on the line so the checkout
      // can put the questions in front of them without re-fetching every listing.
      checkoutFields: listing.checkoutFields,
    }));
    dispatch(closeCart());
    navigate('/checkout');
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center space-y-4">
          <div className="w-12 h-12 border-4 border-[#CDFF00]/20 border-t-[#CDFF00] rounded-full animate-spin mx-auto" />
          <p className="text-gray-500 font-bold text-sm tracking-widest">Loading listing…</p>
        </div>
      </div>
    );
  }

  if (error || !listing) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="text-center space-y-4">
          <Box className="w-16 h-16 mx-auto text-gray-700" />
          <h2 className="text-2xl font-black text-white tracking-tight">{error || 'Not found'}</h2>
          <Link to="/explore" className="px-8 py-3 rounded-2xl bg-[#CDFF00] text-black font-black text-sm tracking-widest inline-block">
            Back to Explore
          </Link>
        </div>
      </div>
    );
  }

  const typeInfo = LISTING_TYPES.find((t) => t.value === listing.listingType) || LISTING_TYPES[0];
  const isSeller = currentUser?.id === listing.sellerId;
  const isEventType = listing.listingType === 'EVENT';
  const isLuggageType = listing.listingType === 'LUGGAGE';
  const isRentalType = listing.listingType === 'RENTAL';
  const openSlots = slots.filter((s) => !s.booked);
  const isServiceType = SERVICE_TYPES.includes(listing.listingType);
  const showSlotPicker = isServiceType && openSlots.length > 0;
  const services = isServiceType ? readServices(listing.meta) : [];
  const chosenService = services.find((s) => s.name === selectedService) || null;
  // What the buyer pays for what they've picked: the chosen service, else the listing price.
  const servicePrice = chosenService ? chosenService.price : Number(listing.price);
  const sellerName = listing.sellerName || seller?.fullName || 'Seller';
  const sellerAvatar = listing.sellerAvatarUrl || seller?.avatarUrl;
  const sellerRating = Number(listing.avgRating) || 0;
  // "Now", as a datetime-local value, so the preferred-time picker can't offer the past.
  const nowLocal = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  // Cancelled tickets stay in the API response so the wallet can show them, but they're not
  // a way into this event — only valid and already-admitted ones count as "you're going".
  const liveTickets = myTickets.filter((t) => t.status !== 'CANCELLED');
  const eventStart = listing.eventStartsAt ? new Date(listing.eventStartsAt) : null;

  // The door, as the server computed it. Read rather than recalculated here: the same numbers
  // decide whether the purchase is allowed, and a "3 left" the browser worked out for itself
  // is a "3 left" the checkout can contradict a second later.
  //
  // salesState is absent on listings served before this existed, and on non-events. Treating
  // that as on-sale keeps those working exactly as they did — the server still refuses an
  // oversell, so the fallback is permissive in the UI and strict where it counts.
  const salesState = listing.salesState || 'ON_SALE';
  const onSale = salesState === 'ON_SALE';
  const ticketsLeft = listing.ticketsRemaining;          // null = uncapped
  const lastFew = ticketsLeft != null && ticketsLeft > 0 && ticketsLeft <= 10;
  // Never offer more than exist. The stepper used to climb without limit, so the only way to
  // discover the event was nearly full was to be refused at checkout.
  const maxQty = ticketsLeft != null ? Math.max(1, ticketsLeft) : 99;

  // Same "server is the authority, absent means treat as buyable" convention as the door
  // numbers above, for the trip's remaining carrying weight.
  const kgLeft = listing.luggageKgRemaining;             // null = uncapped
  const kgLastFew = kgLeft != null && kgLeft > 0 && kgLeft <= 10;
  const maxKgQty = kgLeft != null ? Math.max(1, kgLeft) : 99;

  return (
    <div className="min-h-screen text-white pt-3 pb-10">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        {/* Header Row */}
        <div className="flex items-center justify-between mb-4">
          <Link
            to="/explore"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg glass-strong text-xs font-semibold hover:text-[#CDFF00] transition-colors"
          >
            <MoveLeft className="w-3.5 h-3.5" /> Explore
          </Link>
          <div className="flex gap-2">
            <button
              onClick={toggleSave}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/15 text-xs font-semibold transition-all hover:border-white/40 active:scale-95 ${
                saved ? 'text-[#FF00FF]' : 'text-[#CDFF00]'
              }`}
            >
              <ThumbsUp className={`w-3.5 h-3.5 ${saved ? 'fill-[#FF00FF]' : ''}`} /> {saved ? 'Saved' : 'Save'}
            </button>
            <button
              onClick={() => setShareOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/15 text-xs font-semibold text-white hover:border-white/40 active:scale-95 transition-all"
            >
              <Forward className="w-3.5 h-3.5" /> Share
            </button>
            {listing?.id && <ReportButton targetType="LISTING" targetId={listing.id} />}
          </div>
        </div>

        {listing?.sellerId && <div className="mb-6"><TraderNotice sellerId={listing.sellerId} /></div>}

        {/* 2-Column Layout */}
        <div className="grid md:grid-cols-2 gap-6 md:gap-10 items-start">
          {/* Left: Media — images and video clips in one gallery, with a resilient
              placeholder for anything that fails to load. */}
          <div className="flex flex-col gap-3 min-w-0">
            <ListingGallery
              media={mediaList(listing)}
              title={listing.title}
              typeLabel={typeInfo.label}
            />

            {/* Seller — directly under the photos, so on a phone the buyer sees who they're
                dealing with without scrolling past everything, and the column below is left
                to the listing itself. It used to sit at the very bottom of the details
                column as a small row of 8px text. */}
            <div
              role="link"
              tabIndex={0}
              onClick={() => listing.sellerId && navigate(`/profile/${listing.sellerId}`)}
              onKeyDown={(e) => { if (e.key === 'Enter' && listing.sellerId) navigate(`/profile/${listing.sellerId}`); }}
              className="flex items-center gap-3 p-3 rounded-2xl glass-strong border border-white/10 hover:border-[#CDFF00]/30 transition-colors cursor-pointer group"
            >
              <div className="relative shrink-0">
                <div className="w-12 h-12 rounded-full overflow-hidden bg-gray-800 ring-2 ring-[#CDFF00]/40">
                  {sellerAvatar ? (
                    <img src={uploadUrl(sellerAvatar)} alt={sellerName} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-lg font-black text-[#CDFF00]">
                      {sellerName[0].toUpperCase()}
                    </div>
                  )}
                </div>
                {listing.sellerVerified && (
                  <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#CDFF00] flex items-center justify-center ring-2 ring-black">
                    <ShieldCheck className="w-3 h-3 text-black" />
                  </span>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[10px] font-bold tracking-widest text-gray-500">
                  {isServiceType ? 'Offered by' : 'Sold by'}
                </p>
                <h2 className="text-sm font-black text-white tracking-tight truncate group-hover:text-[#CDFF00] transition-colors">
                  {sellerName}
                </h2>
                <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap text-[11px] text-gray-400 font-semibold">
                  {sellerRating > 0 && (
                    <span className="flex items-center gap-1 text-white">
                      <Sparkle className="w-3 h-3 text-[#CDFF00] fill-[#CDFF00]" /> {sellerRating.toFixed(1)}
                    </span>
                  )}
                  <span>{listing.reviewCount > 0 ? `${listing.reviewCount} review${listing.reviewCount > 1 ? 's' : ''}` : 'New on HustleSpace'}</span>
                  <DistanceBadge lat={seller?.latitude} lng={seller?.longitude} />
                </div>
              </div>
              {!isSeller && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (listing.sellerId) navigate(`/dm/${listing.sellerId}`);
                  }}
                  aria-label={`Message ${sellerName}`}
                  className="shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#CDFF00]/10 border border-[#CDFF00]/30 text-[#CDFF00] text-[11px] font-black tracking-wide hover:bg-[#CDFF00]/20 transition-colors"
                >
                  <MessagesSquare className="w-3.5 h-3.5" /> <span className="hidden min-[360px]:inline">Message</span>
                </button>
              )}
              <ChevronRight className="w-4 h-4 text-gray-600 shrink-0 group-hover:text-[#CDFF00] transition-colors" />
            </div>
          </div>

          {/* Right: Info & Actions */}
          <div className="flex flex-col gap-4">
            {/* Title */}
            <div>
              <Motion.h1
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                className="text-xl sm:text-2xl font-black text-white mb-2 tracking-tighter leading-tight"
              >
                {listing.title}
              </Motion.h1>
              <div className="flex flex-wrap items-center gap-3">
                {listing.avgRating > 0 && (
                  <div className="flex items-center gap-1.5 bg-[#CDFF00] text-black px-2 py-0.5 rounded-lg text-xs font-black">
                    <Sparkle className="w-3 h-3 fill-black" /> {Number(listing.avgRating).toFixed(1)}
                  </div>
                )}
                {listing.locationCity && (
                  <div className="flex items-center gap-1.5 text-gray-500 text-xs font-semibold">
                    <Navigation className="w-3 h-3 text-[#CDFF00]" /> {listing.locationCity}
                  </div>
                )}
                {listing.sellerVerified && (
                  <div className="flex items-center gap-1.5 text-[#A855F7] text-xs font-semibold">
                    <ShieldPlus className="w-3 h-3" /> Trusted Merchant
                  </div>
                )}
              </div>

              {/* When and where — only events publish these, and a ticket is worthless
                  without them, so they sit right under the title rather than in the body. */}
              {isEventType && (eventStart || listing.eventVenue) && (
                <div className="flex flex-wrap items-center gap-3 mt-2.5">
                  {eventStart && (
                    <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#CDFF00]/10 border border-[#CDFF00]/25 text-[#CDFF00] text-xs font-semibold">
                      <CalendarRange className="w-3 h-3" />
                      {eventStart.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}
                      {' · '}
                      {eventStart.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                  {listing.eventVenue && (
                    <span className="flex items-center gap-1.5 text-gray-400 text-[10px] font-bold">
                      <Navigation className="w-3 h-3 text-[#CDFF00]" /> {listing.eventVenue}
                    </span>
                  )}
                </div>
              )}

              {/* Route — a luggage listing is worthless without knowing where it's going,
                  same reasoning as the event date/venue above. */}
              {isLuggageType && listing.destinationCity && (
                <div className="flex items-center gap-1.5 mt-2.5 px-2.5 py-1 rounded-lg bg-[#CDFF00]/10 border border-[#CDFF00]/25 text-[#CDFF00] text-xs font-semibold w-fit">
                  <Luggage className="w-3 h-3" /> {listing.locationCity || 'Collecting'} → {listing.destinationCity}
                </div>
              )}
            </div>

            {/* Price & Actions */}
            <div className="p-4 rounded-2xl glass-strong border border-white/10 relative overflow-hidden">
              <div className="absolute top-0 right-0 w-40 h-40 bg-violet-600/10 blur-[80px]" />
              <div className="relative z-10">
                <div className="flex items-baseline gap-2 mb-3">
                  {services.length > 1 && (
                    <span className="text-xs font-bold text-gray-400">From</span>
                  )}
                  {/* Dark on lime: the price is the first thing read, and the pairing holds
                      high contrast in both themes. */}
                  <span className="rounded-xl bg-[#CDFF00] px-3 py-1 text-2xl sm:text-3xl font-black text-black">
                    {formatPrice(listing.price, listing.currency)}
                  </span>
                  {isLuggageType && (
                    <span className="text-xs font-bold text-gray-400">/ kg</span>
                  )}
                  {isRentalType && (
                    <span className="text-xs font-bold text-gray-400">/ mo</span>
                  )}
                  {listing.negotiable && (
                    <span className="text-xs font-semibold px-2 py-0.5 bg-white/5 border border-white/10 text-[#CDFF00] rounded-md">
                      Negotiable
                    </span>
                  )}
                </div>

                {/* Delivery terms sit with the price, not in the description: they are part
                    of what this costs and part of what the seller is promising, and finding
                    them out at checkout is finding them out too late. Hidden for listings
                    with nothing to send. */}
                {(() => {
                  // Described to whoever is reading it: the seller sees how they will send
                  // it, everyone else sees how they will receive it.
                  const method = describeMethod(listing.shippingMethod, !isSeller);
                  if (!method || listing.shippingMethod === 'NONE') return null;
                  const postage = Number(listing.shippingPrice) || 0;
                  const Icon = method.icon;
                  return (
                    <div className="flex items-center gap-2 mb-3 text-xs font-semibold text-gray-400">
                      <Icon className="w-3.5 h-3.5 text-[#CDFF00]" />
                      <span>{method.label}</span>
                      <span className={postage > 0 ? 'text-white' : 'text-[#CDFF00]'}>
                        {postage > 0 ? `+ ${formatPrice(postage, listing.currency)}` : 'Free'}
                      </span>
                    </div>
                  );
                })()}

                {/* What the buyer pays on top, and what it buys them. Anything paid in the app. */}
                {!isSeller && listing.status !== 'SOLD' && (!isRentalType || listing.payOnPlatform) && Number(listing.price) > 0 && (
                  <BuyerProtectionInfo
                    price={listing.price}
                    currency={listing.currency}
                    quantity={isLuggageType ? kgQty : listing.listingType === 'EVENT' ? ticketQty : 1}
                    shipping={listing.shippingMethod && listing.shippingMethod !== 'NONE' ? listing.shippingPrice : 0}
                  />
                )}

                {/* The menu. Each service has its own price and length; picking one is what
                    the booking (and its price) is for. Shown to the seller too, so they see
                    their listing as buyers do. */}
                {services.length > 0 && (
                  <div className="mb-4">
                    <h4 className="text-xs font-semibold text-gray-400 mb-2">
                      {isSeller ? 'Your services' : 'Choose a service'}
                    </h4>
                    <div className="space-y-1.5" role="radiogroup" aria-label="Services">
                      {services.map((svc) => {
                        const active = svc.name === selectedService;
                        return (
                          <button
                            key={svc.name}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => setSelectedService(svc.name)}
                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border text-left transition-all ${
                              active ? 'bg-[#CDFF00]/10 border-[#CDFF00]' : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                            }`}
                          >
                            <span className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${active ? 'border-[#CDFF00]' : 'border-gray-600'}`}>
                              {active && <span className="w-2 h-2 rounded-full bg-[#CDFF00]" />}
                            </span>
                            <span className="flex-1 min-w-0">
                              <span className="block text-sm font-bold text-white truncate">{svc.name}</span>
                              {svc.durationMins && (
                                <span className="flex items-center gap-1 text-[11px] text-gray-500 font-semibold">
                                  <Clock3 className="w-3 h-3" /> {formatDuration(svc.durationMins)}
                                </span>
                              )}
                            </span>
                            <span className={`text-sm font-black shrink-0 ${active ? 'text-[#CDFF00]' : 'text-white'}`}>
                              {formatPrice(svc.price, listing.currency)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* How to pay: chosen before booking, for every appointment. */}
                {!isSeller && isServiceType && (
                  <div className="mb-4">
                    <h4 className="text-xs font-semibold text-gray-400 mb-2">How would you like to pay?</h4>
                    <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Payment method">
                      {[['IN_APP', 'Pay now', 'Card, held until done'], ['AFTER', 'Pay after', 'Card, once it is done'], ['CASH', 'Cash', 'At the appointment']].map(([value, label, hint]) => (
                        <button key={value} type="button" role="radio" aria-checked={payMethod === value} onClick={() => setPayMethod(value)}
                          className={`rounded-xl border px-2.5 py-2.5 text-left transition-colors ${payMethod === value ? 'border-[#CDFF00] bg-[#CDFF00]/10' : 'border-white/10 bg-white/[0.03] hover:border-white/25'}`}>
                          <span className="block text-sm font-semibold text-white">{label}</span>
                          <span className="block text-[11px] text-gray-400 leading-tight mt-0.5">{hint}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {!isSeller && showSlotPicker && (
                  <div className="space-y-3">
                    <h4 className="text-xs font-semibold text-gray-400">Pick a time</h4>
                    <div className="flex flex-wrap gap-2">
                      {openSlots.map((s) => {
                        const active = selectedSlotId === s.id;
                        const start = new Date(s.startTime);
                        const end = new Date(s.endTime);
                        return (
                          <button
                            key={s.id}
                            onClick={() => setSelectedSlotId(s.id)}
                            className={`px-3 py-2 rounded-xl border text-left transition-all ${
                              active ? 'bg-[#CDFF00] border-[#CDFF00] text-black' : 'bg-white/5 border-white/10 text-white hover:border-white/25'
                            }`}
                          >
                            <span className="block text-xs font-semibold">{start.toLocaleDateString()}</span>
                            <span className="block text-xs font-bold">
                              {start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}–{end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <button
                      onClick={handleBookSlot}
                      disabled={!selectedSlotId || slotBooking}
                      className="w-full py-2.5 rounded-xl bg-[#CDFF00] text-black font-black text-[11px] tracking-[0.2em] shadow-[0_10px_25px_rgba(205,255,0,0.25)] hover:scale-[1.01] transition-transform active:scale-95 flex items-center justify-center gap-2 disabled:opacity-50 disabled:hover:scale-100"
                    >
                      {slotBooking ? (
                        <span className="w-4 h-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />
                      ) : (
                        <CalendarRange className="w-4 h-4" />
                      )}
                      {selectedSlotId
                        ? `${payMethod === 'IN_APP' ? 'Book and pay' : 'Book'}${chosenService ? ` ${chosenService.name}` : ''} · ${formatPrice(servicePrice, listing.currency)}`
                        : 'Pick a time to book'}
                    </button>
                  </div>
                )}

                {/* A service with no open slots: ask for a time. The old fallback here was the
                    goods block — Add to cart, Buy now, item swaps — for a haircut. */}
                {!isSeller && isServiceType && !showSlotPicker && (
                  <div className="space-y-2.5">
                    <div>
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-gray-400 mb-1.5">
                        <CalendarClock className="w-3.5 h-3.5" /> Preferred day and time <span className="text-gray-600 font-bold">(optional)</span>
                      </span>
                      <div className="grid grid-cols-[1fr_auto] gap-2">
                        <input type="date" aria-label="Preferred day" value={prefDate} min={nowLocal.slice(0, 10)} onChange={(e) => setPrefDate(e.target.value)}
                          className="h-11 w-full min-w-0 px-3 rounded-xl bg-white/[0.04] border border-white/10 text-white text-sm outline-none focus:border-[#CDFF00] [color-scheme:dark]" />
                        <input type="time" aria-label="Preferred time" value={prefTime} step={900} onChange={(e) => setPrefTime(e.target.value)} disabled={!prefDate}
                          className="h-11 w-[120px] px-3 rounded-xl bg-white/[0.04] border border-white/10 text-white text-sm outline-none focus:border-[#CDFF00] disabled:opacity-40 [color-scheme:dark]" />
                      </div>
                    </div>
                    <button
                      onClick={handleRequestAppointment}
                      disabled={requesting}
                      className="w-full py-3 rounded-xl bg-[#CDFF00] text-black font-black text-[11px] tracking-[0.2em] shadow-[0_10px_25px_rgba(205,255,0,0.25)] hover:scale-[1.01] transition-transform active:scale-95 flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {requesting ? (
                        <span className="w-4 h-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />
                      ) : (
                        <CalendarRange className="w-4 h-4" />
                      )}
                      Request{chosenService ? ` ${chosenService.name}` : ' appointment'} — {formatPrice(servicePrice, listing.currency)}
                    </button>
                    {listing.negotiable && listing.status === 'ACTIVE' && (
                      <button
                        onClick={handleNegotiate}
                        className="w-full py-2.5 rounded-xl border border-violet-400/50 text-violet-300 font-black text-[11px] tracking-[0.2em] flex items-center justify-center gap-2 hover:bg-violet-500/10 transition-all"
                      >
                        <BadgeDollarSign className="w-4 h-4" /> Negotiate via DM
                      </button>
                    )}
                    <p className="text-[10px] text-gray-500 text-center leading-relaxed">
                      {payMethod === 'CASH' ? 'The seller confirms the time; you pay them in cash at the appointment.'
                        : payMethod === 'AFTER' ? 'The seller confirms the time; you pay in the app after the appointment.'
                        : 'Nothing is charged yet. The seller confirms the time, then you pay to lock it in.'}
                    </p>
                  </div>
                )}

                {!isSeller && isEventType && liveTickets.length > 0 && (
                  // Already holding tickets for this event: lead with the way in, not another
                  // sale. Buying more is still possible from the block underneath.
                  <div className="mb-3 p-3 rounded-xl bg-[#CDFF00]/10 border border-[#CDFF00]/30 space-y-2">
                    <p className="text-xs font-semibold text-[#CDFF00] flex items-center gap-1.5">
                      <CircleCheck className="w-3.5 h-3.5" /> You're going
                    </p>
                    <p className="text-xs text-gray-300">
                      {liveTickets.length} ticket{liveTickets.length > 1 ? 's' : ''} in your wallet.
                      Show the QR at the door.
                    </p>
                    <Link
                      to={`/tickets/${liveTickets[0].id}`}
                      className="w-full py-2 rounded-lg bg-[#CDFF00] text-black font-black text-[10px] tracking-[0.2em] flex items-center justify-center gap-2 hover:bg-[#d9ff33] transition-colors"
                    >
                      <TicketCheck className="w-3.5 h-3.5" /> Open my ticket
                    </Link>
                  </div>
                )}

                {!isSeller && isEventType && (
                  <div className="space-y-3">
                    {/* Why you can't buy, when you can't. The server sends the sentence rather
                        than a code the client has to invent copy for — "sold out", "sales
                        closed" and "already happened" are three different things to do next,
                        and a single generic refusal loses the only useful part. */}
                    {!onSale ? (
                      <div className="px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-center">
                        <p className="text-[11px] font-semibold text-gray-300">
                          {salesState === 'SOLD_OUT' ? 'Sold out'
                            : salesState === 'SALES_CLOSED' ? 'Sales closed'
                            : salesState === 'NOT_YET_ON_SALE' ? 'Not on sale yet'
                            : salesState === 'EVENT_PASSED' ? 'Event has passed'
                            : 'Unavailable'}
                        </p>
                        {listing.salesMessage && (
                          <p className="mt-1 text-[11px] text-gray-500 leading-relaxed">{listing.salesMessage}</p>
                        )}
                      </div>
                    ) : (
                      <>
                        {/* Only shown for a capped event. An uncapped one has no number to
                            report, and inventing "plenty left" would be a claim about a door
                            limit the organiser never set. */}
                        {ticketsLeft != null && (
                          <p className={`text-xs font-semibold text-center ${
                            lastFew ? 'text-[#CDFF00]' : 'text-gray-500'
                          }`}>
                            {ticketsLeft === 1 ? '1 ticket left' : `${ticketsLeft} tickets left`}
                          </p>
                        )}

                        <div className="flex items-center justify-between px-1">
                          <span className="text-xs font-semibold text-gray-500">
                            {liveTickets.length > 0 ? 'Buy more' : 'Tickets'}
                          </span>
                          <div className="flex items-center gap-3">
                            <button
                              onClick={() => setTicketQty((q) => Math.max(1, q - 1))}
                              className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center hover:bg-white/15 transition-colors"
                            >
                              <CircleMinus className="w-3.5 h-3.5" />
                            </button>
                            <span className="text-sm font-black text-white w-5 text-center">{ticketQty}</span>
                            <button
                              onClick={() => setTicketQty((q) => Math.min(maxQty, q + 1))}
                              disabled={ticketQty >= maxQty}
                              className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center hover:bg-white/15 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                            >
                              <CirclePlus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <button
                          onClick={handleBuyTickets}
                          disabled={ticketLoading}
                          className="w-full py-2.5 rounded-xl bg-[#CDFF00] text-black font-black text-[11px] tracking-[0.2em] shadow-[0_10px_25px_rgba(205,255,0,0.25)] hover:scale-[1.01] transition-transform active:scale-95 flex items-center justify-center gap-2 disabled:opacity-50"
                        >
                          {ticketLoading ? (
                            <span className="w-4 h-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />
                          ) : (
                            <TicketCheck className="w-4 h-4" />
                          )}
                          Buy {ticketQty > 1 ? `${ticketQty} Tickets` : 'Ticket'} — {formatPrice(listing.price * ticketQty, listing.currency)}
                        </button>
                      </>
                    )}
                  </div>
                )}

                {/* LUGGAGE: buy kg the same way a ticket is bought — a quantity stepper
                    (kilograms rather than seats) and a total that scales with it. */}
                {!isSeller && isLuggageType && (
                  <div className="space-y-3">
                    {kgLeft != null && (
                      <p className={`text-xs font-semibold text-center ${
                        kgLastFew ? 'text-[#CDFF00]' : 'text-gray-500'
                      }`}>
                        {kgLeft <= 0 ? 'No space left' : `${kgLeft}kg left`}
                      </p>
                    )}
                    <div className="flex items-center justify-between px-1">
                      <span className="text-xs font-semibold text-gray-500">Kilograms</span>
                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => setKgQty((q) => Math.max(1, q - 1))}
                          className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center hover:bg-white/15 transition-colors"
                        >
                          <CircleMinus className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-sm font-black text-white w-8 text-center">{kgQty}kg</span>
                        <button
                          onClick={() => setKgQty((q) => Math.min(maxKgQty, q + 1))}
                          disabled={kgQty >= maxKgQty}
                          className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center hover:bg-white/15 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        >
                          <CirclePlus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <button
                      onClick={handleBuyLuggage}
                      disabled={luggageLoading || (kgLeft != null && kgLeft <= 0)}
                      className="w-full py-2.5 rounded-xl bg-[#CDFF00] text-black font-black text-[11px] tracking-[0.2em] shadow-[0_10px_25px_rgba(205,255,0,0.25)] hover:scale-[1.01] transition-transform active:scale-95 flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {luggageLoading ? (
                        <span className="w-4 h-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />
                      ) : (
                        <Luggage className="w-4 h-4" />
                      )}
                      {kgLeft != null && kgLeft <= 0
                        ? 'No space left'
                        : `Book ${kgQty}kg — ${formatPrice(listing.price * kgQty, listing.currency)}`}
                    </button>
                  </div>
                )}

                {/* RENTAL: the real cost of moving in, then either an instant-purchase
                    button (agent opted to take payment here) or the DM-first enquiry every
                    other negotiable listing already uses — nothing charged either way
                    unless the agent explicitly turned payments on. */}
                {!isSeller && isRentalType && (
                  <div className="space-y-3">
                    {(Number(listing.depositAmount) > 0 || Number(listing.agentFeeAmount) > 0 || Number(listing.billsAmount) > 0) && (
                      <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-1.5">
                        {Number(listing.depositAmount) > 0 && (
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-gray-500 font-bold">Deposit</span>
                            <span className="text-white font-black">{formatPrice(listing.depositAmount, listing.currency)}</span>
                          </div>
                        )}
                        {Number(listing.agentFeeAmount) > 0 && (
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-gray-500 font-bold">Agent fee</span>
                            <span className="text-white font-black">{formatPrice(listing.agentFeeAmount, listing.currency)}</span>
                          </div>
                        )}
                        {Number(listing.billsAmount) > 0 && (
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-gray-500 font-bold">Bills, estimated</span>
                            <span className="text-white font-black">{formatPrice(listing.billsAmount, listing.currency)}/mo</span>
                          </div>
                        )}
                      </div>
                    )}
                    {listing.payOnPlatform ? (
                      <button
                        onClick={handlePayRental}
                        disabled={rentalLoading}
                        className="w-full py-2.5 rounded-xl bg-[#CDFF00] text-black font-black text-[11px] tracking-[0.2em] shadow-[0_10px_25px_rgba(205,255,0,0.25)] hover:scale-[1.01] transition-transform active:scale-95 flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        {rentalLoading ? (
                          <span className="w-4 h-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />
                        ) : (
                          <Banknote className="w-4 h-4" />
                        )}
                        Pay {formatPrice(
                          Number(listing.price) + Number(listing.depositAmount || 0) + Number(listing.agentFeeAmount || 0),
                          listing.currency
                        )} now
                      </button>
                    ) : (
                      <>
                        <button
                          onClick={handleRentalEnquiry}
                          className="w-full py-2.5 rounded-xl bg-[#CDFF00] text-black font-black text-[11px] tracking-[0.2em] shadow-[0_10px_25px_rgba(205,255,0,0.25)] hover:scale-[1.01] transition-transform active:scale-95 flex items-center justify-center gap-2"
                        >
                          <MessageCircle className="w-4 h-4" /> Send enquiry
                        </button>
                        <p className="text-[10px] text-gray-500 text-center leading-relaxed">
                          Nothing is charged. The agent sees your message and replies from there.
                        </p>
                      </>
                    )}
                  </div>
                )}

                {!isSeller && !isServiceType && !isEventType && !isLuggageType && !isRentalType && (
                  <div className="space-y-2">
                    {/* Add to Cart */}
                    <button
                      onClick={handleAddToCart}
                      className={`w-full py-2.5 rounded-xl font-black text-[11px] tracking-[0.2em] flex items-center justify-center gap-2 transition-all hover:scale-[1.01] active:scale-95 ${
                        inCart || addedToCart
                          ? 'bg-green-500/20 border border-green-500/40 text-green-400'
                          : 'bg-white/10 border border-white/20 text-white hover:bg-white/15'
                      }`}
                    >
                      {inCart || addedToCart ? (
                        <><CircleCheck className="w-4 h-4" /> In Cart</>
                      ) : (
                        <><CirclePlus className="w-4 h-4" /> Add to Cart</>
                      )}
                    </button>

                    {/* Buy Now */}
                    <button
                      onClick={handleBuyNow}
                      className="w-full py-2.5 rounded-xl bg-[#CDFF00] text-black font-black text-[11px] tracking-[0.2em] shadow-[0_10px_25px_rgba(205,255,0,0.25)] hover:scale-[1.01] transition-transform active:scale-95 flex items-center justify-center gap-2 group"
                    >
                      <BaggageClaim className="w-4 h-4 group-hover:rotate-12 transition-transform" /> Buy Now
                    </button>

                    {/* Negotiate (only for negotiable listings) */}
                    {listing.negotiable && listing.status === 'ACTIVE' && (
                      <button
                        onClick={handleNegotiate}
                        className="w-full py-2.5 rounded-xl border border-violet-400/50 text-violet-300 font-black text-[11px] tracking-[0.2em] flex items-center justify-center gap-2 hover:bg-violet-500/10 transition-all"
                      >
                        <BadgeDollarSign className="w-4 h-4" /> Negotiate via DM
                      </button>
                    )}

                    {/* Offers do not reserve a listing; the seller must accept the trade. */}
                    {listing.status === 'ACTIVE' && (
                      <button
                        onClick={() => (currentUser ? setSwapOpen(true) : navigate('/login'))}
                        className="w-full py-2.5 rounded-xl border border-[#CDFF00]/40 text-[#CDFF00] font-black text-[11px] tracking-[0.2em] flex items-center justify-center gap-2 bg-[#CDFF00]/10 hover:bg-[#CDFF00]/20 transition-all"
                      >
                        <Recycle className="w-4 h-4" /> Offer an item + money
                      </button>
                    )}
                  </div>
                )}

                {isSeller && isEventType && (
                  // The organiser's own view of their event: the useful action here isn't
                  // buying a ticket, it's working the door.
                  <Link
                    to={`/events/${listing.id}/door`}
                    className="w-full py-2.5 rounded-xl bg-[#CDFF00] text-black font-black text-[11px] tracking-[0.2em] flex items-center justify-center gap-2 hover:scale-[1.01] active:scale-95 transition-transform"
                  >
                    <QrCode className="w-4 h-4" /> Door & guest list
                  </Link>
                )}

                {isSeller && !isEventType && (
                  <div className="text-center py-2 text-gray-500 text-xs font-bold tracking-widest">
                    This is your listing
                  </div>
                )}
              </div>
            </div>

            {/* Description — its own section, full width and readable, instead of small grey
                text squeezed between the price and the buy buttons. */}
            {listing.description && (
              <section className="p-4 sm:p-5 rounded-2xl bg-white/[0.02] border border-white/[0.07]">
                <h2 className="text-[11px] font-semibold text-[#CDFF00] mb-2">
                  {isServiceType ? 'About this service' : 'About this listing'}
                </h2>
                <p className="text-[15px] text-gray-200 leading-relaxed whitespace-pre-wrap break-words">{listing.description}</p>
              </section>
            )}

            {/* Event Updates */}
            {isEventType && (
              <div>
                <h4 className="text-xs font-semibold text-[#CDFF00] mb-2.5 opacity-40">Event Updates</h4>

                {isSeller && (
                  <div className="mb-3 p-3 rounded-2xl border border-white/10 bg-white/[0.03]">
                    <textarea
                      value={updateText}
                      onChange={(e) => setUpdateText(e.target.value)}
                      placeholder="Post an update about your event…"
                      rows={2}
                      className="w-full bg-transparent text-sm text-white placeholder-gray-500 outline-none resize-none"
                    />
                    {updateImagePreview && (
                      <img src={updateImagePreview} alt="" className="mt-2 max-h-32 rounded-xl object-cover" />
                    )}
                    <div className="flex items-center justify-between mt-2 pt-2 border-t border-white/5">
                      <label className="p-1.5 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white cursor-pointer transition-colors">
                        <ImageIcon className="w-4 h-4" />
                        <input type="file" accept="image/*" hidden onChange={handleUpdateImage} />
                      </label>
                      <button
                        onClick={handlePostUpdate}
                        disabled={postingUpdate || (!updateText.trim() && !updateImage)}
                        className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#CDFF00] text-black text-xs font-semibold hover:bg-[#d9ff33] transition-all disabled:opacity-50"
                      >
                        <SendHorizontal className="w-3 h-3" /> Post
                      </button>
                    </div>
                  </div>
                )}

                {eventUpdates.length === 0 ? (
                  <p className="text-xs text-gray-500">No updates posted yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {eventUpdates.map((post) => (
                      <div key={post.id} className="p-3 rounded-2xl border border-white/10 bg-white/[0.02]">
                        <div className="flex items-center gap-2 mb-1.5">
                          <span className="text-xs font-bold text-white">{post.authorName}</span>
                          <span className="text-[10px] text-gray-600">{new Date(post.createdAt).toLocaleDateString()}</span>
                        </div>
                        {post.content && <p className="text-sm text-gray-300 leading-relaxed whitespace-pre-wrap">{post.content}</p>}
                        {post.media?.[0]?.url && (
                          <SmartImage src={post.media[0].url} alt="" className="mt-2 max-h-56 w-full h-56 rounded-xl object-cover" />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

          </div>
        </div>
      </div>

      {shareOpen && <ShareModal type="listing" item={listing} onClose={() => setShareOpen(false)} />}
      {swapOpen && (
        <SwapOfferModal
          listing={listing}
          onClose={() => setSwapOpen(false)}
        />
      )}
    </div>
  );
}
