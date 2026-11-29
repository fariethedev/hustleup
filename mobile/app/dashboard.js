import React, { useCallback, useState } from 'react';
import { Image, Pressable, RefreshControl, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSelector } from 'react-redux';
import { Feather } from '../src/components/native/Icon';
import { bookingsApi, listingsApi, payoutsApi, shopsApi, swapsApi } from '../src/api/client';
import { useRemote } from '../src/hooks/useRemote';
import { Notice, Screen, usePalette } from '../src/components/native/Kit';
import { Group, Row } from '../src/components/native/GroupedList';
import CreateListingModal from '../src/components/listings/CreateListingModal';
import { money } from '../src/utils/marketplace';
import { mediaUrl } from '../src/utils/media';

const SALE_DONE = ['COMPLETED'];
const SHOP_PAID = ['PAID', 'FULFILLED'];

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export default function Dashboard() {
  const user = useSelector(s => s.auth.user);
  const router = useRouter();
  const c = usePalette();
  const [creating, setCreating] = useState(false);

  const fetcher = useCallback(async () => {
    const calls = {
      bookings: bookingsApi.getAll(), sales: shopsApi.sales(), listings: listingsApi.getMyListings(),
      shop: shopsApi.mine(), payouts: payoutsApi.status(), swaps: swapsApi.incoming(),
    };
    const keys = Object.keys(calls);
    const results = await Promise.allSettled(Object.values(calls));
    return Object.fromEntries(results.map((r, i) => [keys[i], r.status === 'fulfilled' ? r.value.data : null]));
  }, []);
  const { data, loading, error, reload } = useRemote(fetcher);

  const bookings = Array.isArray(data?.bookings) ? data.bookings : [];
  const sales = Array.isArray(data?.sales) ? data.sales : [];
  const listings = Array.isArray(data?.listings) ? data.listings : [];
  const shop = data?.shop && data.shop.id ? data.shop : null;
  const sellerBookings = bookings.filter(b => b.role === 'seller');
  const needsReply = sellerBookings.filter(b => ['INQUIRED', 'NEGOTIATING'].includes(b.status) && (b.lastOfferBy || (b.status === 'NEGOTIATING' ? b.sellerId : b.buyerId)) !== user?.id);
  const inProgress = sellerBookings.filter(b => b.status === 'BOOKED');
  const [now] = useState(() => Date.now());
  const appointments = sellerBookings
    .filter(b => ['BOOKED', 'ACCEPTED', 'PAID'].includes(b.status) && b.scheduledAt && Date.parse(b.scheduledAt) > now - 3600000)
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
  const payLabel = b => (b.paymentMethod === 'CASH' ? 'Cash at appointment' : b.paymentMethod === 'AFTER' ? 'Pays after' : b.paymentStatus === 'PAID' || b.paymentStatus === 'SUCCEEDED' ? 'Paid in app' : 'Awaiting payment');
  const earnedByCurrency = {};
  sellerBookings.filter(b => SALE_DONE.includes(b.status)).forEach(b => { earnedByCurrency[b.currency || 'PLN'] = (earnedByCurrency[b.currency || 'PLN'] || 0) + Number(b.agreedPrice || 0); });
  sales.filter(o => SHOP_PAID.includes(o.status)).forEach(o => { earnedByCurrency[o.currency || 'PLN'] = (earnedByCurrency[o.currency || 'PLN'] || 0) + Number(o.totalPrice || 0); });
  const earned = Object.entries(earnedByCurrency);
  const payoutsReady = !!data?.payouts?.payoutsEnabled;
  const pendingSwaps = (Array.isArray(data?.swaps) ? data.swaps : []).filter(s => s.status === 'PENDING').length;
  const openShopOrders = sales.filter(o => o.status === 'PAID').length;
  const events = listings.filter(l => l.listingType === 'EVENT');
  const go = (pathname, params) => router.push(params ? { pathname, params } : pathname);
  const selling = () => go('/profile/orders', { view: 'selling' });

  // Everything waiting on the user, most urgent first. Payouts only nag sellers.
  const attention = [
    needsReply.length > 0 && { icon: 'message-circle', label: `${needsReply.length} offer${needsReply.length > 1 ? 's' : ''} waiting for your reply`, count: needsReply.length, onPress: selling },
    openShopOrders > 0 && { icon: 'package', label: `${openShopOrders} shop order${openShopOrders > 1 ? 's' : ''} to send`, count: openShopOrders, onPress: selling },
    pendingSwaps > 0 && { icon: 'repeat', label: `${pendingSwaps} swap offer${pendingSwaps > 1 ? 's' : ''} to review`, count: pendingSwaps, onPress: () => go('/swaps') },
    !payoutsReady && (listings.length > 0 || shop) && { icon: 'credit-card', label: 'Set up payouts to get paid', subtitle: 'Connect your bank so sales can be paid out', onPress: () => go('/profile/bank') },
  ].filter(Boolean);

  const firstName = user?.fullName?.split(' ')[0] || 'there';
  const card = { borderRadius: 20, backgroundColor: c.card, borderWidth: 1, borderColor: c.line };
  const tools = [
    ['grid', 'Listings', listings.length, () => go('/profile/listings'), '#7D39EB'],
    ['package', 'Sales', sellerBookings.length + sales.length, selling, '#0284C7'],
    ['repeat', 'Swaps', pendingSwaps || null, () => go('/swaps'), '#16A34A'],
    ['chart-column', 'Insights', null, () => go('/profile/insights'), '#D97706'],
    ['landmark', 'Payouts', payoutsReady ? null : '!', () => go('/profile/bank'), '#DB2777'],
    ['wallet', 'Earnings', null, () => go('/profile/wallet'), '#0F766E'],
  ];

  return (
    <Screen back title="Dashboard" refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} tintColor={c.purple} />}>
      {/* Header: who, and the one action sellers take most */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.muted, fontSize: 13 }}>{greeting()}, {firstName}</Text>
          <Text style={{ color: c.text, fontSize: 24, fontWeight: '800' }} accessibilityRole="header">Your dashboard</Text>
        </View>
        <Pressable onPress={() => setCreating(true)} accessibilityRole="button" accessibilityLabel="Add a listing"
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, height: 44, borderRadius: 22, backgroundColor: c.lime, opacity: pressed ? 0.85 : 1 })}>
          <Feather name="plus" size={17} color={c.onLime} /><Text style={{ color: c.onLime, fontWeight: '800', fontSize: 14 }}>Add listing</Text>
        </Pressable>
      </View>

      {error && <Notice message={error} onRetry={reload} />}

      {/* Earnings */}
      <Pressable onPress={() => go('/profile/wallet')} accessibilityRole="button" accessibilityLabel="Earnings"
        style={({ pressed }) => ({ ...card, padding: 18, gap: 12, opacity: pressed ? 0.9 : 1 })}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ flex: 1, color: c.muted, fontSize: 13, fontWeight: '700' }}>Total earned</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 26, borderRadius: 13, backgroundColor: attention.length ? '#F59E0B1F' : c.soft }}>
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: attention.length ? '#F59E0B' : c.success }} />
            <Text style={{ color: attention.length ? '#B45309' : c.text, fontSize: 12, fontWeight: '700' }}>{attention.length ? `${attention.length} to do` : 'All caught up'}</Text>
          </View>
        </View>
        <Text style={{ color: c.text, fontSize: 30, fontWeight: '900' }} numberOfLines={1} adjustsFontSizeToFit>
          {earned.length ? earned.map(([cur, v]) => money(v, cur)).join(' · ') : money(0, 'PLN')}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={{ flex: 1, color: c.muted, fontSize: 12 }}>From completed bookings and paid shop orders</Text>
          <Text style={{ color: c.purple, fontSize: 13, fontWeight: '700' }}>View earnings</Text>
        </View>
      </Pressable>

      {/* What needs you, as actionable cards */}
      {attention.length > 0 && <View style={{ gap: 8 }}>
        <Text style={{ color: c.text, fontSize: 17, fontWeight: '800' }}>Needs you</Text>
        {attention.map(a => (
          <Pressable key={a.label} onPress={a.onPress} accessibilityRole="button"
            style={({ pressed }) => ({ ...card, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderLeftWidth: 4, borderLeftColor: '#F59E0B', opacity: pressed ? 0.85 : 1 })}>
            <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: '#F59E0B1F', alignItems: 'center', justifyContent: 'center' }}><Feather name={a.icon} size={18} color="#B45309" /></View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.text, fontWeight: '700', fontSize: 14 }}>{a.label}</Text>
              {!!a.subtitle && <Text style={{ color: c.muted, fontSize: 12 }}>{a.subtitle}</Text>}
            </View>
            <View style={{ paddingHorizontal: 12, height: 32, borderRadius: 16, backgroundColor: c.soft, justifyContent: 'center' }}><Text style={{ color: c.text, fontWeight: '700', fontSize: 12 }}>Open</Text></View>
          </Pressable>
        ))}
      </View>}

      {/* At a glance */}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {[['Live listings', listings.length, () => go('/profile/listings')], ['In progress', inProgress.length + openShopOrders, selling], ['Appointments', appointments.length, selling]].map(([label, value, onPress]) => (
          <Pressable key={label} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}: ${value}`}
            style={({ pressed }) => ({ ...card, flex: 1, padding: 12, gap: 2, opacity: pressed ? 0.85 : 1 })}>
            <Text style={{ color: c.text, fontSize: 22, fontWeight: '900' }}>{value}</Text>
            <Text style={{ color: c.muted, fontSize: 12 }} numberOfLines={1}>{label}</Text>
          </Pressable>
        ))}
      </View>

      {/* Upcoming appointments */}
      {appointments.length > 0 && <View style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ flex: 1, color: c.text, fontSize: 17, fontWeight: '800' }}>Upcoming appointments</Text>
          <Pressable onPress={selling} hitSlop={8}><Text style={{ color: c.purple, fontWeight: '700', fontSize: 13 }}>See all</Text></Pressable>
        </View>
        {appointments.slice(0, 4).map(b => {
          const d = new Date(b.scheduledAt);
          return (
            <Pressable key={b.id} onPress={() => go('/profile/orders', { view: 'selling', bookingId: String(b.id) })} accessibilityRole="button"
              style={({ pressed }) => ({ ...card, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, opacity: pressed ? 0.85 : 1 })}>
              <View style={{ width: 54, paddingVertical: 6, borderRadius: 14, backgroundColor: c.purpleSoft, alignItems: 'center' }}>
                <Text style={{ color: c.purple, fontSize: 11, fontWeight: '800', textTransform: 'uppercase' }}>{d.toLocaleDateString([], { weekday: 'short' })}</Text>
                <Text style={{ color: c.text, fontSize: 18, fontWeight: '900', lineHeight: 22 }}>{d.getDate()}</Text>
              </View>
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={{ color: c.text, fontWeight: '800', fontSize: 14 }} numberOfLines={1}>{d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {b.buyerName || b.customerName || 'Customer'}</Text>
                <Text style={{ color: c.muted, fontSize: 12 }} numberOfLines={1}>{b.ticketTier || b.listingTitle || 'Appointment'}</Text>
              </View>
              <View style={{ paddingHorizontal: 8, height: 24, borderRadius: 12, justifyContent: 'center', backgroundColor: b.paymentMethod === 'CASH' ? '#16A34A1A' : c.soft }}>
                <Text style={{ color: b.paymentMethod === 'CASH' ? '#15803D' : c.text, fontSize: 11, fontWeight: '700' }}>{payLabel(b)}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>}

      {/* Shop */}
      {shop ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Manage ${shop.name}`} onPress={() => go('/shop/manage')}
          style={({ pressed }) => ({ ...card, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, opacity: pressed ? 0.9 : 1 })}>
          <View style={{ width: 56, height: 56, borderRadius: 14, overflow: 'hidden', backgroundColor: c.purpleSoft, alignItems: 'center', justifyContent: 'center' }}>
            {shop.bannerUrl ? <Image source={{ uri: mediaUrl(shop.bannerUrl) }} style={{ width: '100%', height: '100%' }} /> : <Feather name="store" size={22} color={c.purple} />}
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: c.text, fontSize: 15, fontWeight: '800' }} numberOfLines={1}>{shop.name}</Text>
            <Text style={{ color: c.muted, fontSize: 12 }} numberOfLines={1}>{[`${shop.productCount ?? 0} products`, shop.published === false ? 'Hidden' : 'Live'].join(' · ')}</Text>
          </View>
          <View style={{ paddingHorizontal: 14, height: 36, borderRadius: 18, backgroundColor: c.soft, justifyContent: 'center' }}><Text style={{ color: c.text, fontWeight: '700', fontSize: 13 }}>Manage</Text></View>
        </Pressable>
      ) : data && (
        <Pressable accessibilityRole="button" onPress={() => go('/shop/create')}
          style={({ pressed }) => ({ ...card, flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, backgroundColor: c.purpleSoft, borderColor: c.purple + '40', opacity: pressed ? 0.9 : 1 })}>
          <View style={{ width: 46, height: 46, borderRadius: 15, backgroundColor: c.lime, alignItems: 'center', justifyContent: 'center' }}><Feather name="store" size={20} color={c.onLime} /></View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: c.text, fontSize: 15, fontWeight: '800' }}>Open your free shop</Text>
            <Text style={{ color: c.muted, fontSize: 12 }}>A storefront for products or bookable services, paid straight to your bank.</Text>
          </View>
        </Pressable>
      )}

      {/* Tools */}
      <View style={{ gap: 8 }}>
        <Text style={{ color: c.text, fontSize: 17, fontWeight: '800' }}>Tools</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {tools.map(([icon, label, badge, onPress, tint]) => (
            <Pressable key={label} onPress={onPress} accessibilityRole="button" accessibilityLabel={badge ? `${label}, ${badge}` : label}
              style={({ pressed }) => ({ ...card, width: '31%', flexGrow: 1, alignItems: 'center', gap: 8, paddingVertical: 14, opacity: pressed ? 0.85 : 1 })}>
              <View>
                <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: tint + '1F', alignItems: 'center', justifyContent: 'center' }}><Feather name={icon} size={19} color={tint} /></View>
                {badge != null && badge !== 0 && <View style={{ position: 'absolute', top: -5, right: -9, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, backgroundColor: badge === '!' ? '#F59E0B' : c.lime, borderWidth: 2, borderColor: c.card, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: badge === '!' ? '#FFF' : c.onLime, fontSize: 10, fontWeight: '900' }}>{badge}</Text>
                </View>}
              </View>
              <Text style={{ color: c.text, fontSize: 13, fontWeight: '700' }}>{label}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      {events.length > 0 && (
        <Group title="Event doors" footer="Scan guests' tickets at the door.">
          {events.map(e => <Row key={e.id} icon="maximize" label={e.title} value="Scan" tone="purple" onPress={() => go('/events/' + e.id + '/door')} />)}
        </Group>
      )}

      <CreateListingModal visible={creating} onClose={() => setCreating(false)} onCreated={reload} />
    </Screen>
  );
}
