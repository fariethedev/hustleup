import { usePalette } from '../../src/theme/ThemeProvider';
import { BackButton } from '../../src/components/native/Kit';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, FlatList, Image, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Feather } from '../../src/components/native/Icon';
import { useSelector } from 'react-redux';
import * as WebBrowser from 'expo-web-browser';
import { bookingsApi, shopsApi, claimsApi, payoutsApi } from '../../src/api/client';
import { errorMessage, money } from '../../src/utils/marketplace';
import { deliverySteps, orderLabel, orderState } from '../../src/utils/orderState';
import { stripeUrl } from '../../src/utils/secureLinks';
import { mediaUrl } from '../../src/utils/media';
import { ClaimActions } from '../../src/components/trust/TrustWidgets';
import { DeliverTo, UpcomingAppointments } from '../../src/components/orders/OrderPeople';

const reasons = [['NOT_RECEIVED', 'Not received'], ['DAMAGED', 'Arrived damaged'], ['NOT_AS_DESCRIBED', 'Not as described'], ['OTHER', 'Something else']];
/**
 * Where an order is, from purchase to "it arrived", as a vertical timeline. Each step says
 * what happened (or what happens next) and who does it, so a buyer always knows where
 * their order is and what, if anything, they need to do. Appointments get their own steps:
 * a haircut is booked and done, not shipped and delivered.
 */
const STEP_COPY = {
  PREPARING: ['Being prepared', 'The seller is getting your order ready.', 'Get it ready, then mark it shipped or ready to collect.'],
  SHIPPED: ['Shipped', 'On its way to you.', 'Sent. Add the tracking number so the buyer can follow it.'],
  OUT_FOR_DELIVERY: ['Out for delivery', 'Arriving today.', 'Out for delivery.'],
  READY_FOR_PICKUP: ['Ready to collect', 'Waiting for you to collect it.', 'Waiting for the buyer to collect.'],
  DELIVERED: ['Delivered', 'Check it, then confirm below that it arrived.', 'Delivered. Waiting for the buyer to confirm.'],
  COLLECTED: ['Collected', 'Check it, then confirm below that you have it.', 'Collected. Waiting for the buyer to confirm.'],
};
const fmt = d => (d ? new Date(d).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null);

function orderSteps(order, buyer) {
  const f = order.fulfilment || {};
  const paid = ['PAID', 'TRANSFERRED', 'SUCCEEDED'].includes(order.paymentStatus) || ['PAID', 'FULFILLED', 'COMPLETED'].includes(order.status);
  const confirmed = !!f.buyerConfirmedAt || order.status === 'COMPLETED';
  const appointment = order.kind === 'booking' && (!!order.availabilitySlotId || (!!order.scheduledAt && (!f.shippingMethod || f.shippingMethod === 'NONE')) || ['CASH', 'AFTER'].includes(order.paymentMethod));
  const steps = [{ key: 'ORDERED', title: appointment ? 'Booked' : 'Ordered', desc: appointment ? `For ${fmt(order.scheduledAt) || 'a time to be confirmed'}.` : 'Your order has been placed.', at: order.createdAt, done: true }];

  if (appointment) {
    const happened = order.scheduledAt && new Date(order.scheduledAt) < new Date();
    if (order.paymentMethod === 'CASH') steps.push({ key: 'PAY', title: 'Pay in cash', desc: buyer ? 'Pay the seller in person at the appointment.' : 'The customer pays you in cash at the appointment.', done: confirmed });
    else if (order.paymentMethod === 'AFTER') steps.push({ key: 'PAY', title: 'Pay after', desc: buyer ? 'Pay in the app once the appointment is done.' : 'The customer pays in the app after the appointment.', done: paid });
    else steps.push({ key: 'PAY', title: paid ? 'Paid' : 'Payment', desc: paid ? 'Held safely until the appointment is done.' : 'Pay to lock in your time.', done: paid });
    steps.push({ key: 'APPT', title: 'Appointment', desc: order.scheduledAt ? fmt(order.scheduledAt) : 'Time to be confirmed by the seller.', done: !!happened || confirmed });
    steps.push({ key: 'DONE', title: 'Done', desc: confirmed ? (buyer ? 'All done. Leave a review if you have a moment.' : 'Completed.') : buyer ? 'Marked done once the appointment has happened.' : 'Mark it done once the appointment has happened.', done: confirmed });
  } else {
    steps.push({ key: 'PAID', title: paid ? 'Paid' : 'Waiting for payment', desc: paid ? (buyer ? 'Your money is held safely until you confirm it arrived.' : 'Paid. The money is held until the buyer confirms.') : buyer ? 'Finish paying to send your order to the seller.' : 'Waiting for the buyer to pay.', done: paid });
    const method = f.shippingMethod && deliverySteps[f.shippingMethod] ? f.shippingMethod : 'NONE';
    const flow = method === 'DIGITAL' || method === 'NONE' ? ['DELIVERED'] : deliverySteps[method].filter(st => st !== 'CONFIRMED');
    const reachedIndex = confirmed ? flow.length - 1 : flow.indexOf(f.fulfilmentStatus);
    const when = { SHIPPED: f.shippedAt, DELIVERED: f.deliveredAt, COLLECTED: f.deliveredAt };
    flow.forEach((st, i) => {
      const copy = st === 'DELIVERED' && method === 'DIGITAL' ? ['Sent', 'Check your messages or email for your item.', 'Sent to the buyer.'] : STEP_COPY[st] || [orderLabel(st), '', ''];
      let desc = buyer ? copy[1] : copy[2];
      if (st === 'SHIPPED' && f.trackingNumber) desc = `${f.carrier || 'Tracking'} ${f.trackingNumber}`;
      if (st === 'SHIPPED' && !f.shippedAt && f.estimatedDelivery) desc += ` Estimated ${new Date(f.estimatedDelivery).toLocaleDateString()}.`;
      steps.push({ key: st, title: copy[0], desc, at: when[st], done: paid && i <= reachedIndex });
    });
    steps.push({ key: 'RECEIVED', title: buyer ? 'You confirmed it arrived' : 'Buyer confirmed', desc: confirmed ? (buyer ? 'Thanks. The seller is paid.' : 'The payment is released to you.') : buyer ? 'Confirm once you have it and it is as described.' : 'The payment is released once the buyer confirms.', at: f.buyerConfirmedAt, done: confirmed });
  }
  const current = steps.findIndex(st => !st.done);
  return steps.map((st, i) => ({ ...st, current: i === current }));
}

function OrderTimeline({ order, colors, buyer }) {
  const steps = orderSteps(order, buyer);
  return (
    <View style={{ paddingLeft: 2 }} accessibilityRole="list">
      {steps.map((st, i) => {
        const last = i === steps.length - 1;
        const tone = st.done ? colors.accent : st.current ? colors.text : colors.line;
        return (
          <View key={st.key} style={{ flexDirection: 'row', gap: 12 }} accessibilityLabel={`${st.title}${st.done ? ', done' : st.current ? ', next' : ''}. ${st.desc}`}>
            <View style={{ alignItems: 'center', width: 22 }}>
              <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: st.done ? colors.accent : colors.card, borderWidth: 2, borderColor: tone, alignItems: 'center', justifyContent: 'center' }}>
                {st.done ? <Feather name="check" size={12} color={colors.onAccent} /> : st.current ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.text }} /> : null}
              </View>
              {!last && <View style={{ width: 2, flex: 1, minHeight: 18, backgroundColor: st.done && steps[i + 1].done ? colors.accent : colors.line, marginVertical: 2 }} />}
            </View>
            <View style={{ flex: 1, paddingBottom: last ? 0 : 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                <Text style={{ flex: 1, color: st.done || st.current ? colors.text : colors.muted, fontWeight: st.current ? '800' : '700', fontSize: 14 }}>{st.title}</Text>
                {!!st.at && st.done && <Text style={{ color: colors.muted, fontSize: 11 }}>{fmt(st.at)}</Text>}
              </View>
              {!!st.desc && (st.done || st.current) && <Text style={{ color: colors.muted, fontSize: 12.5, lineHeight: 18 }}>{st.desc}</Text>}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const stepIcons = { CONFIRMED: 'check-circle', PREPARING: 'package', SHIPPED: 'truck', OUT_FOR_DELIVERY: 'truck', READY_FOR_PICKUP: 'map-pin', DELIVERED: 'check-circle', COLLECTED: 'check-circle' };

export default function OrdersScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const user = useSelector(state => state.auth.user);
  const light = usePalette().light;
  const colors = light ? { bg: '#F5F6F3', card: '#FFF', text: '#18181B', muted: '#52525B', line: '#E4E4E7', accent: '#7D39EB', onAccent: '#FFFFFF' } : { bg: '#0E0E10', card: '#1B1B1F', text: '#F5F5F7', muted: '#B4B4BC', line: '#34343A', accent: '#CDFF00', onAccent: '#151A00' };
  const [orders, setOrders] = useState([]);
  const [claims, setClaims] = useState([]);
  const [claimsReady, setClaimsReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [tab, setTab] = useState(params.view === 'selling' ? 'selling' : 'buying');
  const [dialog, setDialog] = useState(null);
  const [detail, setDetail] = useState('');
  const [reason, setReason] = useState('NOT_RECEIVED');
  const [amount, setAmount] = useState('');
  const [formError, setFormError] = useState('');
  const [delivery, setDelivery] = useState({ status: '', carrier: '', trackingNumber: '', trackingUrl: '', note: '' });
  const [feePercent, setFeePercent] = useState(null);
  const [appointments, setAppointments] = useState([]);
  const listRef = useRef(null);
  // Stripe session of a payment started here. Confirmed with the server when the browser
  // closes and again whenever the app returns to the foreground, so a paid booking shows as
  // paid straight away instead of waiting on a webhook (which never reaches a dev server).
  const pendingSession = useRef(null);
  // Set when another screen (a chat offer card, a notification) links to one booking: the
  // list switches to the tab that booking lives on, scrolls to it and highlights it.
  const focusId = typeof params.bookingId === 'string' ? params.bookingId : null;
  const [highlightId, setHighlightId] = useState(null);

  const load = useCallback(async () => {
    // Fetched on its own so an appointments hiccup never marks the orders as failed.
    shopsApi.myAppointments().then(r => setAppointments(Array.isArray(r.data) ? r.data : [])).catch(() => {});
    const results = await Promise.allSettled([bookingsApi.getAll(), shopsApi.orders(), shopsApi.sales(), claimsApi.mine()]);
    const read = index => results[index].status === 'fulfilled' ? results[index].value.data || [] : [];
    setOrders([
      ...read(0).map(order => ({ ...order, kind: 'booking' })),
      ...read(1).map(order => ({ ...order, kind: 'shop', role: 'buyer' })),
      ...read(2).map(order => ({ ...order, kind: 'shop', role: 'seller' })),
    ].sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0)));
    setClaims(read(3));
    setClaimsReady(results[3].status === 'fulfilled');
    const failed = results.some((result, index) => result.status === 'rejected' && !(index === 2 && result.reason?.response?.status === 403));
    setError(failed ? 'Some order information could not load. Pull down to retry. Receipt approval stays disabled if problem reports cannot be checked.' : '');
    setLoading(false); setRefreshing(false);
  }, []);
  const confirmPending = useCallback(async () => {
    const sessionId = pendingSession.current;
    if (!sessionId) return;
    try {
      const res = await bookingsApi.confirmPayment(sessionId);
      if (res.status === 200) pendingSession.current = null; // 202 = not settled yet, keep trying
    } catch { /* the server-side reconciler catches anything missed here */ }
  }, []);
  useFocusEffect(useCallback(() => {
    confirmPending().finally(load);
    payoutsApi.status().then(r => setFeePercent(Number(r.data?.platformFeePercent))).catch(() => {});
    const listener = AppState.addEventListener('change', state => { if (state === 'active') confirmPending().finally(load); });
    return () => listener.remove();
  }, [load, confirmPending]));

  const run = async (operation, inDialog = false) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setFormError('');
    try { await operation(); if (inDialog) setDialog(null); await load(); }
    catch (failure) {
      const message = errorMessage(failure, failure.message || 'Something went wrong. Please retry.');
      if (inDialog) setFormError(message); else Alert.alert('Could not update order', message);
      // A stale negotiation must be re-read before another offer can be made.
      if (failure.response?.status === 409) await load();
    } finally { busyRef.current = false; setBusy(false); }
  };
  const open = (mode, order) => {
    setDialog({ mode, order }); setDetail(''); setReason('NOT_RECEIVED'); setAmount(''); setFormError('');
    const f = order.fulfilment || {};
    setDelivery({ status: f.fulfilmentStatus || 'CONFIRMED', carrier: f.carrier || '', trackingNumber: f.trackingNumber || '', trackingUrl: f.trackingUrl || '', note: '' });
  };
  const close = () => { if (!busyRef.current) setDialog(null); };
  const Button = ({ title, icon, onPress, disabled = false, primary = false }) => <Pressable accessibilityRole="button" accessibilityState={{ disabled: disabled || busy }} disabled={disabled || busy} onPress={onPress} style={[s.button, { borderColor: colors.line, backgroundColor: primary ? '#CDFF00' : colors.card, opacity: disabled || busy ? .45 : 1 }]}>
    {icon && <Feather name={icon} size={18} color={primary ? '#161A00' : colors.accent} />}<Text style={{ color: primary ? '#161A00' : colors.text, fontWeight: '700' }}>{title}</Text>
  </Pressable>;
  const image = order => mediaUrl(order.listingImage || order.productImageUrl || order.imageUrl);
  const claimFor = order => claims.find(claim => claim.orderId === order.id && claim.orderType === (order.kind === 'shop' ? 'SHOP_ORDER' : 'BOOKING'));
  const filtered = orders.filter(order => tab === 'all' || (tab === 'buying') === orderState(order, user?.id).buyer);

  // Step 1 of focusing a linked booking: once orders load, pick the tab it belongs to.
  useEffect(() => {
    if (!focusId || loading) return;
    const target = orders.find(order => order.kind === 'booking' && String(order.id) === focusId);
    if (!target) {
      Alert.alert('Offer not found', 'This offer may have been cancelled, or it belongs to a different account.');
      router.setParams({ bookingId: undefined });
      return;
    }
    setTab(orderState(target, user?.id).buyer ? 'buying' : 'selling');
    setHighlightId(target.id);
  }, [focusId, loading, orders, router, user?.id]);

  // Step 2: after the tab has re-rendered, scroll the card into view, then clear the param
  // so pulling to refresh or coming back later does not jump again.
  useEffect(() => {
    if (!highlightId) return;
    const index = filtered.findIndex(order => order.kind === 'booking' && order.id === highlightId);
    if (index < 0) return;
    const timer = setTimeout(() => {
      listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.1 });
      router.setParams({ bookingId: undefined });
    }, 250);
    return () => clearTimeout(timer);
  }, [highlightId, filtered.length, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = () => {
    const { mode, order } = dialog;
    if (mode === 'claim') return run(() => claimsApi.raise(order.kind === 'shop' ? 'SHOP_ORDER' : 'BOOKING', order.id, reason, detail.trim()), true);
    if (mode === 'counter') return run(() => bookingsApi.counter(order.id, Number(amount.replace(',', '.')), order.version), true);
    return run(() => (order.kind === 'shop' ? shopsApi : bookingsApi).updateFulfilment(order.id, delivery), true);
  };
  const renderOrder = ({ item: order }) => {
    const claim = claimFor(order), state = orderState(order, user?.id, claim);
    const api = order.kind === 'shop' ? shopsApi : bookingsApi;
    const focused = order.kind === 'booking' && order.id === highlightId;
    return <View style={[s.card, { backgroundColor: colors.card, borderColor: focused ? colors.accent : colors.line, borderWidth: focused ? 2 : 1 }]}>
      {focused && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: '#CDFF00' }}>
        <Feather name="tag" size={12} color="#161A00" /><Text style={{ color: '#161A00', fontSize: 11, fontWeight: '800' }}>{state.canRespond ? 'THIS OFFER IS WAITING FOR YOU' : 'THE OFFER YOU OPENED'}</Text>
      </View>}
      <View style={{ flexDirection: 'row', gap: 14 }}>
        {image(order)
          ? <Image source={{ uri: image(order) }} style={{ width: 76, height: 76, borderRadius: 16, backgroundColor: colors.line }} />
          : <View style={{ width: 76, height: 76, borderRadius: 16, backgroundColor: colors.line, alignItems: 'center', justifyContent: 'center' }}><Feather name={order.kind === 'shop' ? 'shopping-bag' : 'package'} size={24} color={colors.muted} /></View>}
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ color: colors.muted, fontSize: 11, letterSpacing: 0.4 }}>{(order.kind === 'shop' ? 'STORE ORDER' : 'MARKETPLACE')}{order.quantity > 1 ? ` · ×${order.quantity}` : ''}</Text>
          <Text style={[s.title, { color: colors.text, fontSize: 16 }]} numberOfLines={2}>{order.listingTitle || order.productName || 'Order'}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800' }}>{money(order.totalPrice ?? order.agreedPrice ?? order.counterPrice ?? order.offeredPrice, order.currency)}</Text>
            <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: state.paid ? '#22C55E22' : colors.line }}><Text style={{ color: state.paid ? '#16A34A' : colors.muted, fontSize: 11, fontWeight: '700', textTransform: 'capitalize' }}>{orderLabel(order.status)}</Text></View>
          </View>
        </View>
      </View>
      {[['credit-card', 'Payment', state.paid ? 'Payment received' : orderLabel(order.paymentStatus || order.status)],
        ['truck', 'Delivery', orderLabel(order.fulfilment?.fulfilmentStatus)],
        ['shield', 'Seller payout', state.payout]].map(([icon, label, value]) => <View key={label} style={s.row}><Feather name={icon} size={20} color={colors.accent} /><View style={{ flex: 1 }}><Text style={{ color: colors.muted, fontSize: 12 }}>{label}</Text><Text style={{ color: colors.text, textTransform: 'capitalize', marginTop: 3 }}>{value}</Text></View></View>)}
      {!state.buyer && ['BOOKED', 'COMPLETED', 'PAID', 'FULFILLED'].includes(order.status) && <DeliverTo order={order} colors={colors} />}
      {state.active && <OrderTimeline order={order} colors={colors} buyer={state.buyer} />}
      {!!order.fulfilment?.trackingNumber && <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text selectable style={{ color: colors.muted, flex: 1 }}>{order.fulfilment.carrier || 'Tracking'} · {order.fulfilment.trackingNumber}</Text>
        {!!order.fulfilment.trackingUrl && /^https:\/\//.test(order.fulfilment.trackingUrl) && <Pressable accessibilityRole="link" onPress={() => WebBrowser.openBrowserAsync(order.fulfilment.trackingUrl)}><Text style={{ color: colors.accent, fontWeight: '700' }}>Track parcel</Text></Pressable>}
      </View>}
      {!state.buyer && feePercent > 0 && state.paid && <Text style={{ color: colors.muted, fontSize: 12 }}>You receive {money((Number(order.totalPrice ?? order.agreedPrice ?? 0)) * (1 - feePercent / 100) + Number(order.fulfilment?.shippingPrice || 0), order.currency)} after the {feePercent}% platform fee (delivery passes through in full).</Text>}
      {!!claim && <Text style={{ color: colors.accent }}>Problem report: {orderLabel(claim.status)}{claim.resolutionNote ? ' — ' + claim.resolutionNote : ''}</Text>}
      {!!claim && <ClaimActions claim={claim} colors={colors} />}
      <View style={s.actions}>
        {state.canRespond && <><Button title="Accept offer" icon="check" primary onPress={() => run(() => bookingsApi.accept(order.id, order.version))} /><Button title="Counter offer" icon="edit-2" onPress={() => open('counter', order)} /></>}
        {state.canCompleteCash && <Button title="Mark done · cash received" icon="check-circle" primary onPress={() => Alert.alert('Mark this appointment done?', 'Only once it has happened and you have been paid in cash.', [{ text: 'Not yet', style: 'cancel' }, { text: 'Mark done', onPress: () => run(() => bookingsApi.complete(order.id)) }])} />}
        {state.canPay && <Button title={state.payAfter ? 'Pay now' : 'Pay securely'} icon="credit-card" primary onPress={() => run(async () => {
          const { data } = await bookingsApi.checkoutSession(order.id);
          pendingSession.current = data.url?.match(/cs_(test|live)_[A-Za-z0-9]+/)?.[0] || null;
          await WebBrowser.openBrowserAsync(stripeUrl(data.url));
          await confirmPending();
        })} />}
        {state.canReceive && <Button title="Confirm received" icon="check-circle" primary disabled={!claimsReady} onPress={() => Alert.alert('Have you checked your goods?', 'Confirm only after checking your purchase. This approves the seller’s payment, subject to payout checks.', [{ text: 'Not yet', style: 'cancel' }, { text: 'Confirm received', onPress: () => run(() => api.confirmReceipt(order.id)) }])} />}
        {state.canReport && <Button title="Report a problem" icon="alert-circle" disabled={!claimsReady} onPress={() => open('claim', order)} />}
        {state.canTrack && <Button title="Update delivery" icon="truck" onPress={() => open('delivery', order)} />}
        {(state.buyer ? order.sellerId : order.buyerId) && <Button title={state.buyer ? 'Message seller' : 'Message buyer'} icon="message-circle" onPress={() => router.push({ pathname: '/(tabs)/messages', params: { partnerId: state.buyer ? order.sellerId : order.buyerId, partnerName: (state.buyer ? order.sellerName : order.buyerName || order.customerName) || '' } })} />}
        {order.kind === 'booking' && ['INQUIRED', 'NEGOTIATING'].includes(order.status) && <Button title="Cancel request" onPress={() => Alert.alert('Cancel this request?', 'No payment is taken for an unaccepted request.', [{ text: 'Keep it', style: 'cancel' }, { text: 'Cancel request', style: 'destructive', onPress: () => run(() => bookingsApi.cancel(order.id, 'Cancelled from mobile')) }])} />}
      </View>
      <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18 }}>Check your purchase before confirming receipt. Seller delivery updates do not approve their own payout. Payment holds, open claims and bank verification still apply.</Text>
    </View>;
  };
  return <SafeAreaView style={[s.screen, { backgroundColor: colors.bg }]}>
    <View style={s.header}><BackButton fallback="/profile" /><Text style={[s.heading, { color: colors.text }]}>Your orders</Text></View>
    <View style={s.tabs}>{['buying', 'selling', 'all'].map(value => <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: tab === value }} onPress={() => setTab(value)} style={[s.button, { backgroundColor: tab === value ? '#CDFF00' : colors.card, borderColor: colors.line }]}><Text style={{ color: tab === value ? '#161A00' : colors.text, textTransform: 'capitalize', fontWeight: '700' }}>{value}</Text></Pressable>)}</View>
    {!!error && <Text accessibilityRole="alert" style={[s.error, { color: light ? '#9F2424' : '#FCA5A5' }]}>{error}</Text>}
    {loading ? <ActivityIndicator color={colors.accent} style={{ margin: 40 }} /> : <FlatList ref={listRef} onScrollToIndexFailed={({ index, averageItemLength }) => { listRef.current?.scrollToOffset({ offset: index * averageItemLength, animated: true }); setTimeout(() => listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.1 }), 300); }} data={filtered} keyExtractor={order => order.kind + order.id} renderItem={renderOrder} ListHeaderComponent={tab === 'selling' ? null : <UpcomingAppointments items={appointments} colors={colors} onOpenShop={a => router.push({ pathname: '/shop/[userId]', params: { userId: 'shop', shopId: String(a.shopId) } })} onCancel={async a => { try { await shopsApi.cancelAppointment(a.id); setAppointments(prev => prev.map(x => x.id === a.id ? { ...x, status: 'CANCELLED' } : x)); } catch (e) { Alert.alert('Could not cancel', errorMessage(e)); } }} />} contentContainerStyle={s.list} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={colors.accent} />} ListEmptyComponent={<View style={s.card}><Text style={{ color: colors.text, fontSize: 18 }}>{error ? 'Orders unavailable' : 'No orders here yet'}</Text><Button title={error ? 'Retry' : 'Explore listings'} onPress={() => error ? load() : router.push('/(tabs)/explore')} /></View>} />}
    <Modal visible={!!dialog} animationType="slide" onRequestClose={close} presentationStyle="pageSheet">
      <SafeAreaView style={[s.screen, { backgroundColor: colors.bg }]}><KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.list}>
        <Button title="Close" icon="x" onPress={close} />
        <Text style={[s.heading, { color: colors.text }]}>{dialog?.mode === 'claim' ? 'Report a problem' : dialog?.mode === 'counter' ? 'Make a counter offer' : 'Update delivery'}</Text>
        <Text style={{ color: colors.muted }}>{dialog?.order.listingTitle || dialog?.order.productName}</Text>
        {dialog?.mode === 'claim' ? <>
          <Text style={{ color: colors.muted, lineHeight: 22 }}>Tell us what happened. An open report holds any unreleased payout while it is reviewed; it does not automatically refund an already released payment.</Text>
          {reasons.map(([value, label]) => <Button key={value} title={label} primary={reason === value} onPress={() => setReason(value)} />)}
          <TextInput accessibilityLabel="Describe the problem" placeholder="Describe the problem (at least 10 characters)" placeholderTextColor={colors.muted} multiline maxLength={1000} value={detail} onChangeText={setDetail} editable={!busy} style={[s.input, { color: colors.text, borderColor: colors.line, minHeight: 130 }]} />
        </> : dialog?.mode === 'counter' ? <><Text style={{ color: colors.muted }}>Offers alternate until one of you accepts. Payment happens only after agreement.</Text><TextInput accessibilityLabel="Counter offer amount" keyboardType="decimal-pad" placeholder="Amount" placeholderTextColor={colors.muted} value={amount} onChangeText={setAmount} editable={!busy} style={[s.input, { color: colors.text, borderColor: colors.line }]} /></> : dialog && <>
          <DeliverTo order={dialog.order} colors={colors} />
          {(deliverySteps[dialog.order.fulfilment?.shippingMethod] || deliverySteps.NONE).map(step => { const steps = deliverySteps[dialog.order.fulfilment?.shippingMethod] || deliverySteps.NONE; const previous = steps.indexOf(dialog.order.fulfilment?.fulfilmentStatus); return <Button key={step} title={orderLabel(step)} icon={stepIcons[step]} primary={delivery.status === step} disabled={steps.indexOf(step) < previous} onPress={() => setDelivery({ ...delivery, status: step })} />; })}
          {['COURIER', 'POST', 'PARCEL_LOCKER'].includes(dialog.order.fulfilment?.shippingMethod) && ['carrier', 'trackingNumber', 'trackingUrl'].map(field => <TextInput key={field} autoCapitalize={field === 'trackingUrl' ? 'none' : 'sentences'} keyboardType={field === 'trackingUrl' ? 'url' : 'default'} accessibilityLabel={field === 'carrier' ? 'Carrier' : field === 'trackingUrl' ? 'Tracking link' : 'Tracking number'} placeholder={field === 'carrier' ? 'Carrier (e.g. InPost, DPD)' : field === 'trackingUrl' ? 'Tracking link (https://…)' : 'Tracking number'} placeholderTextColor={colors.muted} value={delivery[field]} onChangeText={value => setDelivery({ ...delivery, [field]: value })} editable={!busy} style={[s.input, { color: colors.text, borderColor: colors.line }]} />)}
          <TextInput accessibilityLabel="Delivery note" placeholder="Optional note for the buyer" placeholderTextColor={colors.muted} value={delivery.note} onChangeText={note => setDelivery({ ...delivery, note })} editable={!busy} maxLength={1000} style={[s.input, { color: colors.text, borderColor: colors.line }]} />
        </>}
        {!!formError && <Text accessibilityRole="alert" style={{ color: light ? '#9F2424' : '#FCA5A5' }}>{formError}</Text>}
        <Button title={busy ? 'Saving…' : dialog?.mode === 'claim' ? 'Submit report' : dialog?.mode === 'counter' ? 'Send counter offer' : 'Save & notify buyer'} primary disabled={dialog?.mode === 'claim' ? detail.trim().length < 10 : dialog?.mode === 'counter' ? !(Number(amount.replace(',', '.')) > 0 && Number.isFinite(Number(amount.replace(',', '.')))) : false} onPress={submit} />
      </ScrollView></KeyboardAvoidingView></SafeAreaView>
    </Modal>
  </SafeAreaView>;
}
const s = StyleSheet.create({
  screen: { flex: 1 }, header: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 16 },
  back: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  heading: { fontSize: 26, fontWeight: '800' }, title: { fontSize: 20, fontWeight: '700' },
  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, paddingBottom: 12 },
  list: { padding: 20, paddingBottom: 48, gap: 16 }, card: { borderWidth: 1, borderRadius: 22, padding: 18, gap: 14, marginBottom: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { minHeight: 48, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 16, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  input: { minHeight: 52, padding: 14, borderWidth: 1, borderRadius: 14, textAlignVertical: 'top', fontSize: 16 },
  error: { paddingHorizontal: 20, paddingBottom: 12, lineHeight: 20 },
});
