import React, { useCallback, useRef, useState } from 'react';
import { Alert, Image, Modal, Pressable, ScrollView, Share, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '../../src/components/native/Icon';
import FloatingCart from '../../src/components/native/FloatingCart';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSelector } from 'react-redux';
import { bookingsApi, directMessagesApi, listingsApi, shopsApi, ticketsApi, followsApi } from '../../src/api/client';
import { useRemote } from '../../src/hooks/useRemote';
import { Notice, Copy, Button, usePalette, BackButton } from '../../src/components/native/Kit';
import { storeListing, discoveryCartItem } from '../../src/utils/discovery';
import { canPurchaseListing, cartKey, categoryLabel, errorMessage, money, ticketTiers } from '../../src/utils/marketplace';
import { mediaUrl } from '../../src/utils/media';
import { useCart } from '../../src/store/CartProvider';
import SwapOfferSheet from '../../src/components/listings/SwapOfferSheet';
import { ReportButton, TraderNotice } from '../../src/components/trust/TrustWidgets';
import { RentalCosts, ViewingSheet, ViewingSummary, confirmCancelViewing, useViewings } from '../../src/components/listings/RentalViewing';
import * as WebBrowser from 'expo-web-browser';
import { SERVICE_TYPES, ServiceBooking, ServiceTimes } from '../../src/components/listings/ServiceBooking';
import BuyerProtectionInfo from '../../src/components/listings/BuyerProtectionInfo';

/**
 * A listing, photo first: a tall swipeable gallery, then a rounded sheet with the title,
 * price, seller and details separated by thin dividers, and a sticky bar to buy or book.
 */
export default function Listing() {
  const { id } = useLocalSearchParams();
  const router = useRouter(), colors = usePalette();
  const { width } = useWindowDimensions();
  const user = useSelector(s => s.auth.user);
  const cart = useCart();
  const [cartError, setCartError] = useState('');
  const [followingBusy, setFollowingBusy] = useState(false);
  const followLock = useRef(false);
  const [followOverride, setFollowOverride] = useState(null);
  const [offerOpen, setOfferOpen] = useState(false);
  const [offerPrice, setOfferPrice] = useState('');
  const [offerNote, setOfferNote] = useState('');
  const [offerBusy, setOfferBusy] = useState(false);
  const [tierId, setTierId] = useState(null);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [descOpen, setDescOpen] = useState(false);
  const [swapOpen, setSwapOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const gallery = useRef(null);
  const showPhoto = i => { setPhotoIndex(i); gallery.current?.scrollTo({ x: i * imageWidth, animated: true }); };
  const fetcher = useCallback(async () => {
    let listing;
    if (String(id).startsWith('shop:')) {
      const [, shopId, productId] = String(id).split(':');
      const shop = (await shopsApi.get(shopId)).data;
      const product = shop.products?.find(p => String(p.id) === productId);
      if (!product) throw new Error('Product unavailable');
      listing = storeListing(shop, product);
    } else listing = (await listingsApi.getById(id)).data;
    let tickets = [], ticketError = false;
    if (user?.id && listing.listingType === 'EVENT') {
      try { tickets = (await ticketsApi.forEventMine(id)).data; }
      catch { ticketError = true; }
    }
    let relationship = null;
    if (user?.id && listing.sellerId && listing.sellerId !== user.id) {
      try { relationship = (await followsApi.relationship(listing.sellerId)).data; } catch { /* Show retryable follow feedback without hiding the listing. */ }
    }
    return { listing, tickets, ticketError, relationship };
  }, [id, user]);
  const { data, loading, error, reload } = useRemote(fetcher);
  const listing = data?.listing;
  const tiers = ticketTiers(listing);
  const tier = tiers.find(t => t.id === tierId) || null;
  const baseItem = listing ? discoveryCartItem(listing) : null;
  // A tiered ticket is its own cart line, priced at that tier (the server re-prices it anyway).
  const item = baseItem && tier ? { ...baseItem, ticketTier: tier.id, price: tier.price, title: `${listing.title} — ${tier.name}` } : baseItem;
  const inCart = item && cart.items.some(row => cartKey(row) === cartKey(item));
  const pending = item && cart.isPending(item);
  const own = user?.id && listing?.sellerId === user.id;
  const event = listing?.listingType === 'EVENT';
  const unavailable = listing?.status && listing.status !== 'ACTIVE';
  const images = (listing?.mediaUrls || []).map(mediaUrl).filter(Boolean);
  // Rooms and flats are viewed before anything else: no offers or counter-offers, just a
  // straight path to booking a viewing, with the full cost of moving in laid out.
  const rental = listing?.listingType === 'RENTAL';
  const viewings = useViewings(listing?.id, rental && !String(id).startsWith('shop:'));
  const [viewingOpen, setViewingOpen] = useState(false);
  const openViewing = () => (user ? setViewingOpen(true) : router.push('/login'));
  // Luggage space is bought by the kilogram, like tickets by the seat: pick a weight, book
  // it, pay on Stripe, then track it in Orders. Mirrors the website's kg stepper.
  const luggage = listing?.listingType === 'LUGGAGE';
  const [kg, setKg] = useState(1);
  const [kgBusy, setKgBusy] = useState(false);
  const kgLeft = listing?.luggageKgRemaining ?? null;
  const maxKg = kgLeft != null ? Math.max(1, kgLeft) : 99;
  const bookKg = async () => {
    if (!user) { router.push('/login'); return; }
    setKgBusy(true);
    try {
      const { data: booking } = await bookingsApi.create({ listingId: listing.id, quantity: kg });
      if (booking?.id) {
        const { data: session } = await bookingsApi.checkoutSession(booking.id);
        const url = session?.checkoutUrl || session?.url;
        if (url) await WebBrowser.openBrowserAsync(url);
      }
      router.push({ pathname: '/profile/orders', params: booking?.id ? { bookingId: String(booking.id) } : {} });
    } catch (e) { Alert.alert('Could not book that space', errorMessage(e, 'Please try again.')); }
    finally { setKgBusy(false); }
  };
  // Full-bleed gallery: the photos lead the page, the details below stay compact.
  const imageWidth = width;
  const relationship = followOverride?.id === id ? followOverride.value : data?.relationship;
  const follow = async () => {
    if (!user) { router.push('/login'); return; }
    if (followLock.current || own) return;
    followLock.current = true; setFollowingBusy(true); setCartError('');
    try {
      const current = relationship || (await followsApi.relationship(listing.sellerId)).data;
      if (current.blocked || current.blockedBy) throw new Error('This follow is unavailable.');
      if (current.isFollowing || current.followRequested) await followsApi.unfollow(listing.sellerId);
      else await followsApi.follow(listing.sellerId);
      const updated = (await followsApi.relationship(listing.sellerId)).data;
      setFollowOverride({ id, value: updated });
    } catch (e) { setCartError(e.response?.data?.error || e.message || 'Could not update follow status.'); }
    finally { followLock.current = false; setFollowingBusy(false); }
  };
  const add = async () => {
    if (!user) { router.push('/login'); return; }
    if (inCart || pending) { router.push('/cart'); return; }
    if (!cart.ready || unavailable || own) return;
    if (tiers.length && !tier) { setCartError('Choose a ticket type first.'); return; }
    try { setCartError(''); await cart.add(item); if (event) router.push('/cart'); }
    catch { setCartError('Could not add this item. Please try again.'); }
  };
  // One tap from "I want this" to the payment screen: no detour through browsing the cart.
  const buyNow = async () => {
    if (!user) { router.push('/login'); return; }
    if (!cart.ready || unavailable || own) return;
    try { if (!inCart && !pending) await cart.add(item); router.push('/checkout'); }
    catch { setCartError('Could not start checkout. Please try again.'); }
  };
  // Negotiated checkout, as on the web: an offer becomes a booking the seller can accept or
  // counter, and a live offer card lands in the chat so the conversation carries the deal.
  const sendOffer = async () => {
    const price = Number(String(offerPrice).replace(',', '.'));
    if (!(price > 0)) { Alert.alert('Enter an amount', 'Your offer must be more than zero.'); return; }
    setOfferBusy(true);
    try {
      const { data: booking } = await bookingsApi.create({ listingId: listing.id, offeredPrice: price });
      await directMessagesApi.sendMessage(listing.sellerId, offerNote.trim() || `Offer: ${money(price, listing.currency)} for ${listing.title}`, { type: 'OFFER', bookingId: booking.id });
      setOfferOpen(false); setOfferPrice(''); setOfferNote('');
      router.push({ pathname: '/(tabs)/messages', params: { partnerId: listing.sellerId, partnerName: listing.sellerName || 'Seller' } });
    } catch (e) { Alert.alert('Offer not sent', errorMessage(e, 'Please try again.')); }
    finally { setOfferBusy(false); }
  };
  const service = SERVICE_TYPES.includes(listing?.listingType);
  const purchasable = listing && !own && !rental && !luggage && !service && canPurchaseListing(listing);
  const rentalBar = rental && !own;
  const luggageBar = luggage && !own;
  const sellerAvatar = listing?.sellerAvatarUrl ? mediaUrl(listing.sellerAvatarUrl) : null;
  const messageSeller = () => (user ? router.push({ pathname: '/(tabs)/messages', params: { partnerId: listing.sellerId, partnerName: listing.sellerName || 'Seller' } }) : router.push('/login'));
  const following = relationship?.isFollowing || relationship?.followRequested;

  // Seller: one compact row. Message as an icon, follow as a pill.
  const sellerRow = listing?.sellerId && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
    <Pressable onPress={() => router.push('/profile/' + listing.sellerId)} accessibilityRole="button" accessibilityLabel={`${listing.sellerName || 'Seller'}, view profile`}
      style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}>
      <View style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden', backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' }}>
        {sellerAvatar ? <Image source={{ uri: sellerAvatar }} style={{ width: '100%', height: '100%' }} /> : <Text style={{ color: colors.purple, fontWeight: '900', fontSize: 17 }}>{(listing.sellerName || '?')[0].toUpperCase()}</Text>}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }} numberOfLines={1}>{listing.sellerName || 'Community member'}</Text>
        <Text style={{ color: colors.muted, fontSize: 13 }} numberOfLines={1}>
          {listing.avgRating > 0 ? `★ ${Number(listing.avgRating).toFixed(1)}${listing.reviewCount ? ` (${listing.reviewCount})` : ''} · ` : ''}{event ? 'Organiser' : service ? 'Provider' : 'Seller'}
        </Text>
      </View>
    </Pressable>
    {!own && <>
      <Pressable onPress={messageSeller} accessibilityRole="button" accessibilityLabel={`Message ${listing.sellerName || 'the seller'}`}
        style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}>
        <Feather name="message-circle" size={18} color={colors.text} />
      </Pressable>
      <Pressable onPress={follow} disabled={followingBusy} accessibilityRole="button" accessibilityState={{ selected: !!following, busy: followingBusy }}
        style={({ pressed }) => ({ height: 44, paddingHorizontal: 16, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: following ? colors.soft : colors.text, opacity: pressed || followingBusy ? 0.7 : 1 })}>
        <Text style={{ color: following ? colors.text : colors.bg, fontWeight: '700', fontSize: 14 }}>{relationship?.isFollowing ? 'Following' : relationship?.followRequested ? 'Requested' : 'Follow'}</Text>
      </Pressable>
    </>}
  </View>;

  const divider = <View style={{ height: 1, backgroundColor: colors.line }} />;
  const sectionTitle = text => <Text style={{ color: colors.text, fontWeight: '800', fontSize: 17 }}>{text}</Text>;
  const meta = [categoryLabel(listing?.listingType), listing?.locationCity].filter(Boolean).join(' · ');
  const priceText = listing ? (Number(listing.price) === 0 ? 'Free' : (tiers.length ? 'From ' : '') + money(listing.price, listing.currency)) : '';
  const unit = event && !tiers.length ? ' / ticket' : luggage ? ' / kg' : rental ? ' / month' : '';

  // Sticky bar shell, shared by buying, renting and luggage.
  const bar = children => <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 12, paddingBottom: Math.max(insets.bottom, 12), backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.line }}>{children}</View>;
  const primaryBtn = (label, onPress, { icon, disabled } = {}) => <TouchableOpacity onPress={onPress} disabled={disabled} accessibilityRole="button"
    style={{ minHeight: 52, paddingHorizontal: 24, borderRadius: 26, backgroundColor: colors.lime, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: disabled ? 0.6 : 1 }}>
    {icon && <Feather name={icon} size={17} color={colors.onLime} />}
    <Text style={{ color: colors.onLime, fontWeight: '900', fontSize: 16 }}>{label}</Text>
  </TouchableOpacity>;
  const muteBtn = label => <View style={{ minHeight: 52, paddingHorizontal: 22, borderRadius: 26, backgroundColor: colors.soft, justifyContent: 'center' }}><Text style={{ color: colors.muted, fontWeight: '800' }}>{label}</Text></View>;

  return <View style={{ flex: 1, backgroundColor: colors.bg }}>
    {loading ? <View style={{ flex: 1, paddingTop: insets.top + 60, padding: 20 }}><Notice loading message="Loading listing…" /></View>
      : error ? <View style={{ flex: 1, paddingTop: insets.top + 60, padding: 20 }}><Notice message={error} onRetry={reload} /></View>
      : listing && <ScrollView contentContainerStyle={{ paddingBottom: purchasable || rentalBar || luggageBar ? 130 : 48 }} showsVerticalScrollIndicator={false}>
      {/* Photos lead: tall, swipeable, with dots. */}
      <View>
        {images.length ? <ScrollView ref={gallery} horizontal pagingEnabled showsHorizontalScrollIndicator={false} scrollEventThrottle={16}
          onScroll={e => setPhotoIndex(Math.round(e.nativeEvent.contentOffset.x / imageWidth))}>
          {images.map((uri, index) => <Image key={uri + index} source={{ uri }} accessibilityLabel={'Listing photo ' + (index + 1)} resizeMode="cover" style={{ width: imageWidth, height: Math.round(imageWidth * 1.25), backgroundColor: colors.soft }} />)}
        </ScrollView> : <View style={{ width: imageWidth, height: Math.round(imageWidth * 0.8), backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' }}><Feather name="image" size={40} color={colors.muted} /></View>}
        {images.length > 1 && <View accessibilityLabel={`Photo ${photoIndex + 1} of ${images.length}`} style={{ position: 'absolute', bottom: 40, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.35)' }}>
          {images.map((_, i) => <Pressable key={i} onPress={() => showPhoto(i)} hitSlop={8} accessibilityLabel={`Show photo ${i + 1}`}
            style={{ width: i === photoIndex ? 18 : 7, height: 7, borderRadius: 4, backgroundColor: i === photoIndex ? '#FFF' : 'rgba(255,255,255,0.55)' }} />)}
        </View>}
        <View style={{ position: 'absolute', top: insets.top + 8, left: 14, right: 14, flexDirection: 'row', justifyContent: 'space-between' }}>
          <BackButton overlay />
          <TouchableOpacity accessibilityLabel="Share" onPress={() => Share.share({ message: `${listing.title} — ${money(listing.price, listing.currency)} on HustleSpace` })} style={overlayBtn}><Feather name="share-2" size={18} color="#FFF" /></TouchableOpacity>
        </View>
      </View>

      {/* Details on a sheet that overlaps the bottom of the photo. */}
      <View style={{ marginTop: -24, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: colors.bg, paddingHorizontal: 20, paddingTop: 22, gap: 20 }}>
        <View style={{ gap: 8 }}>
          {!!meta && <Text style={{ color: colors.muted, fontSize: 13, fontWeight: '600' }}>{meta}</Text>}
          <Text style={{ color: colors.text, fontSize: 24, fontWeight: '800', lineHeight: 30 }}>{listing.title}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
            <View style={{ paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12, backgroundColor: colors.lime }}>
              <Text style={{ color: colors.onLime, fontSize: 26, fontWeight: '900' }}>{priceText}</Text>
            </View>
            {!!unit && <Text style={{ fontSize: 15, fontWeight: '600', color: colors.muted }}>{unit.trim()}</Text>}
          </View>
          {!!listing.swapEnabled && <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, backgroundColor: colors.purpleSoft }}><Feather name="repeat" size={13} color={colors.purple} /><Text style={{ color: colors.purple, fontSize: 12, fontWeight: '800' }}>Open to swaps · cash top-ups welcome</Text></View>}
          {unavailable && <Text style={{ color: colors.danger, fontSize: 14, fontWeight: '700' }}>No longer available</Text>}
        </View>

        {!own && !unavailable && (!rental || listing.payOnPlatform) && Number(item?.price ?? listing.price) > 0 && (
          <BuyerProtectionInfo c={colors} currency={listing.currency}
            price={item?.price ?? listing.price} quantity={luggage ? kg : 1}
            shipping={listing.shippingMethod && listing.shippingMethod !== 'NONE' ? listing.shippingPrice : 0} />
        )}

        {sellerRow}
        {divider}

        {event && <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><Feather name="calendar" size={17} color={colors.purple} /><Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>{listing.eventStartsAt ? new Date(listing.eventStartsAt).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Date to be announced'}</Text></View>
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><Feather name="map-pin" size={17} color={colors.purple} /><Text style={{ color: colors.text, fontSize: 15 }}>{listing.eventVenue || 'Venue to be announced'}</Text></View>
          {listing.eventCapacity != null && <Text style={{ color: colors.muted, fontSize: 13 }}>Capacity {listing.eventCapacity}</Text>}
        </View>}

        {event && tiers.length > 0 && <View style={{ gap: 10 }}>
          {sectionTitle('Choose your ticket')}
          {tiers.map(t => {
            const on = tierId === t.id;
            return <Pressable key={t.id} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setTierId(t.id)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1.5, borderColor: on ? colors.purple : colors.line, backgroundColor: on ? colors.purpleSoft : colors.card }}>
              <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: on ? colors.purple : colors.muted, alignItems: 'center', justifyContent: 'center' }}>{on && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.purple }} />}</View>
              <View style={{ flex: 1 }}><Text style={{ color: colors.text, fontWeight: '800' }}>{t.name}</Text>{!!t.quantity && <Text style={{ color: colors.muted, fontSize: 12 }}>{t.quantity} available</Text>}</View>
              <Text style={{ color: colors.text, fontWeight: '900' }}>{Number(t.price) === 0 ? 'Free' : money(t.price, listing.currency)}</Text>
            </Pressable>;
          })}
        </View>}

        {!!listing.description && <View style={{ gap: 8 }}>
          {sectionTitle(event ? 'About this event' : service ? 'About this service' : 'Description')}
          <Text numberOfLines={descOpen ? undefined : 6} style={{ color: colors.text, fontSize: 15, lineHeight: 24 }}>{listing.description}</Text>
          {listing.description.length > 260 && <Pressable onPress={() => setDescOpen(v => !v)} hitSlop={8} style={{ alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' }}><Text style={{ color: colors.purple, fontSize: 14, fontWeight: '700' }}>{descOpen ? 'Show less' : 'Read more'}</Text></Pressable>}
        </View>}

        {luggage && <View style={{ gap: 12 }}>
          {sectionTitle('Route and space')}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Feather name="luggage" size={18} color={colors.purple} />
            <Text style={{ flex: 1, color: colors.text, fontWeight: '700', fontSize: 15 }} numberOfLines={2}>{listing.locationCity || 'Collection point'} to {listing.destinationCity || 'destination'}</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1, padding: 12, borderRadius: 14, backgroundColor: colors.soft }}><Text style={{ color: colors.muted, fontSize: 12 }}>Price</Text><Text style={{ color: colors.text, fontWeight: '800' }}>{money(listing.price, listing.currency)} / kg</Text></View>
            <View style={{ flex: 1, padding: 12, borderRadius: 14, backgroundColor: colors.soft }}><Text style={{ color: colors.muted, fontSize: 12 }}>Space left</Text><Text style={{ color: kgLeft != null && kgLeft <= 10 ? colors.purple : colors.text, fontWeight: '800' }}>{kgLeft == null ? (listing.luggageCapacityKg ? `${listing.luggageCapacityKg} kg` : 'No limit') : kgLeft <= 0 ? 'Full' : `${kgLeft} kg`}</Text></View>
          </View>
          {!own && !(kgLeft != null && kgLeft <= 0) && <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ color: colors.text, fontWeight: '700' }}>How many kilograms?</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Pressable accessibilityLabel="Less" onPress={() => setKg(v => Math.max(1, v - 1))} style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}><Feather name="minus" size={16} color={colors.text} /></Pressable>
              <Text style={{ color: colors.text, fontWeight: '900', fontSize: 17, minWidth: 48, textAlign: 'center' }}>{kg} kg</Text>
              <Pressable accessibilityLabel="More" disabled={kg >= maxKg} onPress={() => setKg(v => Math.min(maxKg, v + 1))} style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', opacity: kg >= maxKg ? 0.4 : 1 }}><Feather name="plus" size={16} color={colors.text} /></Pressable>
            </View>
          </View>}
          <Text style={{ color: colors.muted, fontSize: 13 }}>Payment is held until you confirm your items arrived.</Text>
        </View>}

        {service && (own ? <ServiceTimes listing={listing} /> : <ServiceBooking listing={listing} user={user} />)}
        {rental && <RentalCosts listing={listing} />}
        {rental && <ViewingSummary data={viewings.data} own={own} onBook={openViewing} onCancel={() => confirmCancelViewing(listing.id, viewings.reload)} />}

        {event && !!data.tickets?.length && <TouchableOpacity onPress={() => router.push('/tickets')} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 16, backgroundColor: colors.purpleSoft }}><Feather name="credit-card" size={18} color={colors.purple} /><Text style={{ color: colors.purple, fontWeight: '800', flex: 1 }}>You have {data.tickets.length} ticket(s) · open wallet</Text></TouchableOpacity>}
        {data.ticketError && <Notice message="Could not check your existing tickets." onRetry={reload} />}

        {/* Negotiable listings: the offer sheet below creates the offer and posts it as a card in
            the chat with the seller, who accepts or counters. Its trigger had gone missing. */}
        {!own && !unavailable && !event && !rental && !luggage && !!listing.negotiable && Number(listing.price) > 0 && <TouchableOpacity accessibilityRole="button"
          onPress={() => (user ? setOfferOpen(true) : router.push('/login'))}
          style={{ height: 48, borderRadius: 24, borderWidth: 1, borderColor: colors.purple, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 }}>
          <Feather name="tag" size={15} color={colors.purple} /><Text style={{ color: colors.purple, fontWeight: '800' }}>Make an offer</Text>
        </TouchableOpacity>}

        {!own && !unavailable && !event && !rental && !!listing.swapEnabled && <TouchableOpacity onPress={() => (user ? setSwapOpen(true) : router.push('/login'))} style={{ height: 48, borderRadius: 24, borderWidth: 1, borderColor: colors.purple, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 }}><Feather name="repeat" size={15} color={colors.purple} /><Text style={{ color: colors.purple, fontWeight: '800' }}>Offer a swap</Text></TouchableOpacity>}

        {own && <View style={{ padding: 14, borderRadius: 16, backgroundColor: colors.soft, gap: 10 }}><Text style={{ color: colors.text, fontWeight: '600' }}>This is your {event ? 'event' : 'listing'}.</Text>{event && <Button onPress={() => router.push('/events/' + listing.id + '/door')}>Guest list & scanner</Button>}</View>}
        {!!(cartError || cart.storageError) && <Notice message={cartError || cart.storageError} />}

        {divider}
        {!!listing.sellerId && <TraderNotice sellerId={listing.sellerId} />}
        {!own && !!user && <ReportButton targetType="LISTING" targetId={listing.id} />}
      </View>
    </ScrollView>}

    {/* Sticky purchase bar */}
    {purchasable && bar(<>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.muted, fontSize: 12 }}>{tier ? tier.name : event ? 'Tickets from' : 'Price'}</Text>
        <Text style={{ color: colors.text, fontSize: 19, fontWeight: '900' }} numberOfLines={1}>{Number(item?.price ?? listing.price) === 0 ? 'Free' : money(item?.price ?? listing.price, listing.currency)}</Text>
      </View>
      {unavailable ? muteBtn('Unavailable') : event ? primaryBtn(pending ? 'Continue checkout' : 'Get tickets', add, { disabled: !cart.ready }) : <>
        <TouchableOpacity accessibilityLabel={inCart ? 'View cart' : 'Add to cart'} onPress={add} disabled={!cart.ready}
          style={{ width: 52, height: 52, borderRadius: 26, borderWidth: 1, borderColor: inCart ? colors.purple : colors.line, alignItems: 'center', justifyContent: 'center', backgroundColor: inCart ? colors.purpleSoft : 'transparent' }}>
          <Feather name={inCart ? 'check' : 'shopping-bag'} size={20} color={inCart ? colors.purple : colors.text} />
        </TouchableOpacity>
        {primaryBtn(pending ? 'Continue checkout' : 'Buy now', buyNow, { disabled: !cart.ready })}
      </>}
    </>)}
    {rentalBar && bar(<>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.muted, fontSize: 12 }}>Rent</Text>
        <Text style={{ color: colors.text, fontSize: 19, fontWeight: '900' }} numberOfLines={1}>{money(listing.price, listing.currency)}<Text style={{ fontSize: 13, fontWeight: '600', color: colors.muted }}> / month</Text></Text>
        {!!viewings.data?.count && <Text style={{ color: colors.purple, fontSize: 12, fontWeight: '700' }}>{viewings.data.count} viewing{viewings.data.count === 1 ? '' : 's'} booked</Text>}
      </View>
      {unavailable ? muteBtn('No longer available') : <>
        {!!listing.payOnPlatform && <TouchableOpacity accessibilityLabel="Reserve and pay" onPress={buyNow} disabled={!cart.ready}
          style={{ minHeight: 52, paddingHorizontal: 16, borderRadius: 26, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: colors.text, fontWeight: '800' }}>Reserve</Text>
        </TouchableOpacity>}
        {primaryBtn(viewings.data?.mine ? 'Change viewing' : 'Book a viewing', openViewing, { icon: 'calendar' })}
      </>}
    </>)}
    {listing && rental && <ViewingSheet visible={viewingOpen} listing={listing} data={viewings.data} onClose={() => setViewingOpen(false)}
      onBooked={t => { setViewingOpen(false); viewings.reload(); Alert.alert('Viewing booked', `See you ${t.toLocaleString([], { weekday: 'long', hour: '2-digit', minute: '2-digit' })}. The agent has been told.`); }} />}
    {luggageBar && bar(<>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.muted, fontSize: 12 }}>{kg} kg</Text>
        <Text style={{ color: colors.text, fontSize: 19, fontWeight: '900' }} numberOfLines={1}>{money(Number(listing.price) * kg, listing.currency)}</Text>
      </View>
      {unavailable || (kgLeft != null && kgLeft <= 0) ? muteBtn('No space left') : primaryBtn(kgBusy ? 'Booking…' : `Book ${kg} kg`, bookKg, { icon: 'luggage', disabled: kgBusy })}
    </>)}
    {listing && !own && <FloatingCart bottom={purchasable || rentalBar || luggageBar ? 100 : 24} />}

    <SwapOfferSheet visible={swapOpen} target={listing} onClose={() => setSwapOpen(false)} />
    <Modal visible={offerOpen} transparent animationType="slide" onRequestClose={() => setOfferOpen(false)}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' }}>
        <View style={{ backgroundColor: colors.bg, padding: 20, gap: 12, borderTopLeftRadius: 24, borderTopRightRadius: 24 }}>
          <Copy heading style={{ fontSize: 20 }}>Make an offer</Copy>
          {!!listing && <Copy muted>Asking price {money(listing.price, listing.currency)}. The seller can accept or counter; you only pay once you agree.</Copy>}
          <TextInput accessibilityLabel="Offer amount" keyboardType="decimal-pad" placeholder={`Your offer (${listing?.currency || 'PLN'})`} placeholderTextColor={colors.muted} value={offerPrice} onChangeText={setOfferPrice} style={{ color: colors.text, borderWidth: 1, borderColor: colors.line, borderRadius: 14, padding: 14, fontSize: 18 }} />
          <TextInput accessibilityLabel="Message to seller" placeholder="Add a message (optional)" placeholderTextColor={colors.muted} value={offerNote} onChangeText={setOfferNote} multiline maxLength={500} style={{ color: colors.text, borderWidth: 1, borderColor: colors.line, borderRadius: 14, padding: 14, minHeight: 70 }} />
          <Button busy={offerBusy} onPress={sendOffer}>Send offer</Button>
          <Button secondary onPress={() => setOfferOpen(false)}>Cancel</Button>
        </View>
      </View>
    </Modal>
  </View>;
}

const overlayBtn = { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' };
