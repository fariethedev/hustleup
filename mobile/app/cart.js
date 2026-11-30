import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, LayoutAnimation, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { Feather } from '../src/components/native/Icon';
import * as Haptics from 'expo-haptics';
import { useCart } from '../src/store/CartProvider';
import { bookingsApi, listingsApi, shopsApi } from '../src/api/client';
import { cartKey, money } from '../src/utils/marketplace';
import { buyerFee } from '../src/utils/buyerFee';
import { discoveryCartItem } from '../src/utils/discovery';
import { mediaUrl } from '../src/utils/media';
import { usePalette, BackButton } from '../src/components/native/Kit';

/** Who an item is bought from: one group per shop, one per marketplace seller. */
const sellerOf = (item) => item.kind === 'product'
  ? { key: `shop:${item.shopId}`, name: item.shopName || 'Shop', icon: 'store', route: item.sellerId ? { pathname: '/shop/[userId]', params: { userId: item.sellerId, shopId: item.shopId } } : null }
  : { key: `seller:${item.sellerId || 'market'}`, name: item.sellerName || item.seller?.fullName || 'Marketplace seller', icon: 'user', route: item.sellerId ? `/profile/${item.sellerId}` : null };
const tap = () => { try { Haptics.selectionAsync(); } catch { /* optional */ } };
const QUICK_BUY = ['GOODS', 'FASHION', 'FOOD'];
const PAID = ['PAID', 'FULFILLED', 'COMPLETED', 'TRANSFERRED'];
/** The bookings and shop orders a started payment covers (tolerates older saved sessions). */
const sessionIds = session => ({
  bookings: session.bookingIds || (session.kind !== 'product' ? session.orderIds || [] : []),
  shopOrders: session.shopOrderIds || (session.kind === 'product' ? session.orderIds || [] : []),
});

/** One pill: minus (a bin at 1), the count, plus. */
function Stepper({ value, max = 99, onChange, onRemove, label, c }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: c.line, borderRadius: 22 }}>
      <Pressable onPress={() => { tap(); if (value > 1) onChange(value - 1); else onRemove(); }} hitSlop={4}
        accessibilityRole="button" accessibilityLabel={value > 1 ? `One fewer ${label}` : `Remove ${label}`}
        style={{ width: 44, height: 40, alignItems: 'center', justifyContent: 'center' }}>
        <Feather name={value > 1 ? 'minus' : 'trash-2'} size={16} color={value > 1 ? c.text : c.danger} />
      </Pressable>
      <Text accessibilityLabel={`Quantity ${value}`} style={{ color: c.text, fontWeight: '800', fontSize: 15, minWidth: 22, textAlign: 'center' }}>{value}</Text>
      <Pressable disabled={value >= max} onPress={() => { tap(); onChange(value + 1); }} hitSlop={4}
        accessibilityRole="button" accessibilityLabel={`One more ${label}`}
        style={{ width: 44, height: 40, alignItems: 'center', justifyContent: 'center', opacity: value >= max ? 0.35 : 1 }}>
        <Feather name="plus" size={16} color={c.text} />
      </Pressable>
    </View>
  );
}

/**
 * The cart, in the same clean style as the listing page: items grouped by seller and split by
 * thin dividers, a plain summary, a few photo-first suggestions and one way forward.
 */
export default function CartScreen() {
  const router = useRouter();
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const { items, add, quantity, ready, sessions, isPending, storageError, finishSession, dropSession } = useCart();
  const [suggestions, setSuggestions] = useState([]);
  const [cancelling, setCancelling] = useState(false);

  /**
   * Lets go of a payment that was started but never finished, so its items can be edited again.
   * Checks with the server first: if it actually went through, the items are cleared and the
   * buyer is pointed at their orders instead of being told nothing was charged.
   */
  const cancelPayment = (group) => {
    const session = sessions[group];
    if (!session || cancelling) return;
    Alert.alert('Cancel this payment?', 'If you did not finish paying, nothing is charged and your items become editable again.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Cancel payment', style: 'destructive', onPress: async () => {
        setCancelling(true);
        try {
          const ids = sessionIds(session);
          const sessionId = session.sessionId || session.url?.match(/cs_(test|live)_[A-Za-z0-9]+/)?.[0];
          if (sessionId) await bookingsApi.confirmPayment(sessionId).catch(() => {});
          const [b, o] = await Promise.all([
            ids.bookings.length ? bookingsApi.getAll().then(r => r.data || []).catch(() => []) : [],
            ids.shopOrders.length ? shopsApi.orders().then(r => r.data || []).catch(() => []) : [],
          ]);
          const all = [...b.filter(x => ids.bookings.includes(x.id)), ...o.filter(x => ids.shopOrders.includes(x.id))];
          if (all.length && all.every(x => PAID.includes(x.status) || PAID.includes(x.paymentStatus))) {
            finishSession(group);
            Alert.alert('Already paid', 'That payment went through, so those items are now in your orders.', [
              { text: 'OK', style: 'cancel' }, { text: 'View orders', onPress: () => router.push('/profile/orders') },
            ]);
            return;
          }
          LayoutAnimation.easeInEaseOut();
          dropSession(group);
        } finally { setCancelling(false); }
      } },
    ]);
  };
  const groupOf = item => Object.entries(sessions).find(([, s]) => s?.keys?.includes(cartKey(item)))?.[0];

  useFocusEffect(useCallback(() => {
    let alive = true;
    listingsApi.getRecommended().then(({ data }) => {
      if (!alive) return;
      const list = Array.isArray(data) ? data : data?.content || [];
      setSuggestions(list.filter(l => QUICK_BUY.includes(l.listingType) && (!l.status || l.status === 'ACTIVE')).slice(0, 10));
    }).catch(() => {});
    return () => { alive = false; };
  }, []));

  const sellers = [];
  items.forEach(item => {
    const seller = sellerOf(item);
    let group = sellers.find(g => g.key === seller.key);
    if (!group) { group = { ...seller, rows: [] }; sellers.push(group); }
    group.rows.push(item);
  });
  const count = items.reduce((n, item) => n + item.quantity, 0);
  const currencies = [...new Set(items.map(item => item.currency || 'PLN'))];
  const single = currencies.length === 1 ? currencies[0] : null;
  const subtotal = items.reduce((t, item) => t + Number(item.price) * item.quantity, 0);
  const delivery = items.reduce((t, item) => t + Number(item.shippingPrice || 0), 0);
  const protection = buyerFee(items.map(item => Number(item.price) * item.quantity));
  const total = subtotal + delivery + protection;
  const inProgress = Object.keys(sessions).length > 0;
  const inCartKeys = new Set(items.map(cartKey));
  const ideas = suggestions.filter(l => !inCartKeys.has(cartKey(discoveryCartItem(l))));

  const remove = item => { tap(); LayoutAnimation.easeInEaseOut(); quantity(item, 0); };
  const clearAll = () => Alert.alert('Empty your cart?', 'Everything in it will be removed.', [
    { text: 'Keep', style: 'cancel' },
    { text: 'Empty cart', style: 'destructive', onPress: () => { LayoutAnimation.easeInEaseOut(); items.filter(i => !isPending(i)).forEach(i => quantity(i, 0)); } },
  ]);
  const divider = <View style={{ height: 1, backgroundColor: c.line }} />;

  const Suggestions = ideas.length > 0 && (
    <View style={{ gap: 12 }}>
      <Text style={{ color: c.text, fontSize: 18, fontWeight: '800', paddingHorizontal: 20 }}>{items.length ? 'You might also like' : 'Popular right now'}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingHorizontal: 20 }}>
        {ideas.map(l => {
          const photo = l.mediaUrls?.[0] || l.imageUrl;
          return (
            <View key={l.id} style={{ width: 150, gap: 8 }}>
              <Pressable onPress={() => router.push({ pathname: '/listing/[id]', params: { id: l.id } })} accessibilityRole="button" accessibilityLabel={`View ${l.title}`}
                style={{ borderRadius: 16, overflow: 'hidden', backgroundColor: c.soft }}>
                {photo ? <Image source={{ uri: mediaUrl(photo) }} style={{ width: 150, height: 188 }} contentFit="cover" />
                  : <View style={{ width: 150, height: 188, alignItems: 'center', justifyContent: 'center' }}><Feather name="image" size={24} color={c.muted} /></View>}
                <View style={{ position: 'absolute', left: 8, bottom: 8, paddingHorizontal: 10, height: 28, borderRadius: 14, backgroundColor: c.card, justifyContent: 'center' }}>
                  <Text style={{ color: c.text, fontSize: 13, fontWeight: '800' }}>{money(l.price, l.currency)}</Text>
                </View>
                <Pressable onPress={() => { tap(); add(discoveryCartItem(l)); }} accessibilityRole="button" accessibilityLabel={`Add ${l.title} to cart`} hitSlop={6}
                  style={{ position: 'absolute', right: 8, bottom: 8, width: 32, height: 32, borderRadius: 16, backgroundColor: c.lime, alignItems: 'center', justifyContent: 'center' }}>
                  <Feather name="plus" size={16} color={c.onLime} />
                </Pressable>
              </Pressable>
              <Text numberOfLines={2} style={{ color: c.text, fontSize: 13, fontWeight: '600', lineHeight: 18 }}>{l.title}</Text>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={['top']}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8 }}>
        <BackButton />
        <View style={{ flex: 1 }} />
        {items.length > 0 && <Pressable onPress={clearAll} hitSlop={10} accessibilityRole="button" style={{ minHeight: 44, paddingHorizontal: 6, justifyContent: 'center' }}><Text style={{ color: c.muted, fontSize: 14, fontWeight: '600' }}>Clear all</Text></Pressable>}
      </View>

      {!ready ? <ActivityIndicator color={c.purple} style={{ marginTop: 40 }} /> : !items.length ? (
        <ScrollView contentContainerStyle={{ paddingTop: 24, paddingBottom: 40 + insets.bottom, gap: 32 }}>
          <View style={{ alignItems: 'center', paddingHorizontal: 32, gap: 10 }}>
            <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center', marginBottom: 6 }}>
              <Feather name="shopping-bag" size={38} color={c.text} />
            </View>
            <Text style={{ color: c.text, fontSize: 22, fontWeight: '800' }}>Your cart is empty</Text>
            <Text style={{ color: c.muted, fontSize: 15, textAlign: 'center', lineHeight: 22 }}>Add things from any seller and pay for them all at once.</Text>
            <Pressable onPress={() => router.push('/(tabs)/explore')} style={({ pressed }) => ({ marginTop: 12, height: 52, paddingHorizontal: 28, borderRadius: 26, backgroundColor: c.lime, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.85 : 1 })}>
              <Text style={{ color: c.onLime, fontWeight: '900', fontSize: 16 }}>Start shopping</Text>
            </Pressable>
          </View>
          {Suggestions}
        </ScrollView>
      ) : (
        <>
          <ScrollView contentContainerStyle={{ gap: 24, paddingBottom: 140 + insets.bottom }} showsVerticalScrollIndicator={false}>
            <View style={{ paddingHorizontal: 20, gap: 4 }}>
              <Text style={{ color: c.text, fontSize: 28, fontWeight: '800', letterSpacing: -0.4 }}>Your cart</Text>
              <Text style={{ color: c.muted, fontSize: 15 }}>{count} item{count === 1 ? '' : 's'} from {sellers.length} seller{sellers.length === 1 ? '' : 's'}</Text>
            </View>

            {inProgress && (
              <Pressable onPress={() => router.push('/checkout')} accessibilityRole="button" style={{ marginHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, backgroundColor: c.purpleSoft }}>
                <Feather name="clock" size={18} color={c.purple} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: c.text, fontWeight: '800', fontSize: 14 }}>Payment in progress</Text>
                  <Text style={{ color: c.muted, fontSize: 13 }}>Some items are held until you finish or cancel it.</Text>
                </View>
                <Text style={{ color: c.purple, fontWeight: '800', fontSize: 14 }}>Finish</Text>
              </Pressable>
            )}
            {inProgress && (
              <Pressable onPress={() => cancelPayment(Object.keys(sessions)[0])} disabled={cancelling} accessibilityRole="button"
                style={{ marginHorizontal: 20, marginTop: -12, alignSelf: 'flex-start', minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {cancelling ? <ActivityIndicator size="small" color={c.muted} /> : <Feather name="x-circle" size={16} color={c.muted} />}
                <Text style={{ color: c.text, fontSize: 14, fontWeight: '700', textDecorationLine: 'underline' }}>Cancel payment and edit my cart</Text>
              </Pressable>
            )}

            {sellers.map(group => (
              <View key={group.key} style={{ marginHorizontal: 20, borderRadius: 20, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, overflow: 'hidden' }}>
                <Pressable disabled={!group.route} onPress={() => router.push(group.route)} accessibilityRole="button"
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, minHeight: 56 }}>
                  <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' }}><Feather name={group.icon} size={15} color={c.text} /></View>
                  <Text style={{ color: c.text, fontWeight: '700', fontSize: 15, flex: 1 }} numberOfLines={1}>{group.name}</Text>
                  {!!group.route && <Feather name="chevron-right" size={18} color={c.muted} />}
                </Pressable>
                {group.rows.map(item => {
                  const locked = isPending(item);
                  const max = item.stockQuantity != null ? item.stockQuantity : 99;
                  const photo = item.mediaUrls?.[0] || item.imageUrl;
                  const name = item.title || item.name;
                  return (
                    <View key={cartKey(item)}>
                      {divider}
                      <View style={{ flexDirection: 'row', gap: 14, padding: 16 }}>
                        <Pressable onPress={() => item.kind !== 'product' && router.push({ pathname: '/listing/[id]', params: { id: item.id } })} accessibilityLabel={`View ${name}`}>
                          {photo ? <Image source={{ uri: mediaUrl(photo) }} style={{ width: 84, height: 105, borderRadius: 14, backgroundColor: c.soft }} contentFit="cover" />
                            : <View style={{ width: 84, height: 105, borderRadius: 14, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' }}><Feather name="image" size={22} color={c.muted} /></View>}
                        </Pressable>
                        <View style={{ flex: 1, gap: 4 }}>
                          <Text style={{ color: c.text, fontWeight: '700', fontSize: 15, lineHeight: 20 }} numberOfLines={2}>{name}</Text>
                          <Text style={{ color: c.text, fontWeight: '900', fontSize: 17 }}>{money(Number(item.price) * item.quantity, item.currency)}</Text>
                          <Text style={{ color: c.muted, fontSize: 13 }} numberOfLines={1}>
                            {item.quantity > 1 ? `${money(item.price, item.currency)} each · ` : ''}{Number(item.shippingPrice) > 0 ? `+ ${money(item.shippingPrice, item.currency)} delivery` : 'Free delivery'}{max < 99 ? ` · ${max} left` : ''}
                          </Text>
                          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
                            {locked
                              ? <View style={{ paddingHorizontal: 12, height: 32, borderRadius: 16, backgroundColor: c.purpleSoft, justifyContent: 'center' }}><Text style={{ color: c.purple, fontSize: 13, fontWeight: '700' }}>In checkout</Text></View>
                              : <Stepper value={item.quantity} max={max} label={name} c={c} onChange={v => quantity(item, v)} onRemove={() => remove(item)} />}
                            {locked
                              ? <Pressable onPress={() => cancelPayment(groupOf(item))} disabled={cancelling} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Cancel the payment holding ${name}`} style={{ minHeight: 40, justifyContent: 'center' }}>
                                <Text style={{ color: c.text, fontSize: 14, fontWeight: '600', textDecorationLine: 'underline' }}>Cancel payment</Text>
                              </Pressable>
                              : <Pressable onPress={() => remove(item)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${name}`} style={{ minHeight: 40, justifyContent: 'center' }}>
                                <Text style={{ color: c.muted, fontSize: 14, fontWeight: '600', textDecorationLine: 'underline' }}>Remove</Text>
                              </Pressable>}
                          </View>
                        </View>
                      </View>
                    </View>
                  );
                })}
              </View>
            ))}

            {single ? (
              <View style={{ marginHorizontal: 20, gap: 12 }}>
                <Text style={{ color: c.text, fontSize: 18, fontWeight: '800' }}>Summary</Text>
                <Row c={c} label={`Items (${count})`} value={money(subtotal, single)} />
                <Row c={c} label="Delivery" value={delivery ? money(delivery, single) : 'Free'} />
                {protection > 0 && <Row c={c} label="Buyer protection" value={money(protection, single)} />}
                {divider}
                <Row c={c} label="Total" value={money(total, single)} strong />
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 4 }}>
                  <Feather name="shield" size={17} color={c.purple} style={{ marginTop: 1 }} />
                  <Text style={{ flex: 1, color: c.muted, fontSize: 13, lineHeight: 19 }}>Sellers are paid only after you confirm your order arrived as described.</Text>
                </View>
              </View>
            ) : <Text style={{ marginHorizontal: 20, color: c.muted, fontSize: 14, lineHeight: 20 }}>Prices are in {currencies.join(' and ')}, so you pay once per currency at checkout.</Text>}

            {Suggestions}
            {!!storageError && <Text style={{ marginHorizontal: 20, color: c.danger, fontSize: 13 }}>{storageError}</Text>}
          </ScrollView>

          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingTop: 12, paddingBottom: insets.bottom + 12, backgroundColor: c.card, borderTopWidth: 1, borderTopColor: c.line }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.muted, fontSize: 12 }}>{single ? 'Total' : 'Multiple currencies'}</Text>
              <Text style={{ color: c.text, fontSize: 19, fontWeight: '900' }} numberOfLines={1}>{single ? money(total, single) : `${count} items`}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={`Checkout, ${count} items`} onPress={() => router.push('/checkout')}
              style={({ pressed }) => ({ minHeight: 52, paddingHorizontal: 26, borderRadius: 26, backgroundColor: c.lime, flexDirection: 'row', alignItems: 'center', gap: 8, opacity: pressed ? 0.88 : 1 })}>
              <Feather name="lock" size={16} color={c.onLime} />
              <Text style={{ color: c.onLime, fontWeight: '900', fontSize: 16 }}>Checkout</Text>
            </Pressable>
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

function Row({ c, label, value, strong }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Text style={{ color: strong ? c.text : c.muted, fontSize: strong ? 17 : 15, fontWeight: strong ? '800' : '500' }}>{label}</Text>
      <Text style={{ color: c.text, fontSize: strong ? 17 : 15, fontWeight: strong ? '900' : '600' }}>{value}</Text>
    </View>
  );
}
