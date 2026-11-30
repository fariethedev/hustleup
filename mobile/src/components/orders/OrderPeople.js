import React from 'react';
import { Alert, Linking, Pressable, Text, View } from 'react-native';
import { Feather } from '../native/Icon';
import { recipientOf } from '../../utils/recipient';

const mapsUrl = (address, city) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([address, city].filter(Boolean).join(', '))}`;
const when = iso => (iso ? new Date(iso).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Time to be confirmed');

function Line({ icon, children, color, onPress }) {
  const body = <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
    <Feather name={icon} size={15} color={color.muted} style={{ marginTop: 2 }} />
    <Text selectable style={{ flex: 1, color: onPress ? color.accent : color.text, fontSize: 14, lineHeight: 20 }}>{children}</Text>
  </View>;
  return onPress ? <Pressable onPress={onPress} accessibilityRole="link" hitSlop={6}>{body}</Pressable> : body;
}

/**
 * The seller's "who and where" for an order, open on the card, so marking something delivered
 * never leaves them wondering whose parcel it was or where it went.
 */
export function DeliverTo({ order, colors }) {
  const r = recipientOf(order);
  if (!r || (!r.name && !r.address && !r.phone)) return null;
  const heading = r.shipped ? 'DELIVER TO' : r.method === 'DIGITAL' ? 'SEND TO' : 'CUSTOMER';
  return <View style={{ gap: 6, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.card }}>
    <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 }}>{heading}</Text>
    {!!r.name && <Line icon="user" color={colors}>{r.name}</Line>}
    {r.shipped && (r.address
      ? <Line icon="map-pin" color={colors}>{r.address}</Line>
      : <Text style={{ color: '#D97706', fontSize: 13 }}>No address given. Message the buyer to ask.</Text>)}
    {!r.shipped && r.method === 'PICKUP' && <Line icon="map-pin" color={colors}>Collecting in person</Line>}
    {!!r.phone && <Line icon="phone" color={colors} onPress={() => Linking.openURL(`tel:${r.phone}`)}>{r.phone}</Line>}
  </View>;
}

/**
 * The customer's upcoming shop appointments (a haircut, a salon visit): what, when, where to go.
 * Appointments are confirmed the moment they are booked, so this is the customer's reminder.
 */
export function UpcomingAppointments({ items, colors, onCancel, onOpenShop }) {
  const now = Date.now();
  const upcoming = (items || [])
    .filter(a => a.status === 'CONFIRMED' && (!a.endTime || Date.parse(a.endTime) > now))
    .sort((a, b) => (Date.parse(a.startTime) || 0) - (Date.parse(b.startTime) || 0));
  if (!upcoming.length) return null;
  return <View style={{ gap: 10, marginBottom: 4 }}>
    <Text style={{ color: colors.text, fontSize: 18, fontWeight: '800' }}>Your appointments</Text>
    {upcoming.map(a => <View key={a.id} style={{ gap: 8, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: '#38BDF8', backgroundColor: colors.card }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Feather name="calendar" size={14} color="#0EA5E9" />
        <Text style={{ color: '#0EA5E9', fontSize: 11, fontWeight: '800', letterSpacing: 0.6 }}>CONFIRMED</Text>
      </View>
      <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800' }}>{a.serviceName}</Text>
      <Line icon="clock" color={colors}>{when(a.startTime)}</Line>
      <Line icon="shopping-bag" color={colors} onPress={() => onOpenShop?.(a)}>{a.shopName || 'Shop'}</Line>
      {a.shopAddress
        ? <Line icon="map-pin" color={colors} onPress={() => Linking.openURL(mapsUrl(a.shopAddress, a.shopCity))}>{a.shopAddress}{a.shopCity ? `, ${a.shopCity}` : ''} · Directions</Line>
        : <Text style={{ color: '#D97706', fontSize: 13 }}>{a.shopCity ? `${a.shopCity}. ` : ''}The shop has not added its address yet. Message them to ask where to go.</Text>}
      <Pressable accessibilityRole="button" onPress={() => Alert.alert('Cancel this appointment?', 'The slot is freed for someone else and the shop is told.', [
        { text: 'Keep it', style: 'cancel' },
        { text: 'Cancel appointment', style: 'destructive', onPress: () => onCancel?.(a) },
      ])} style={({ pressed }) => ({ alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: colors.line, opacity: pressed ? 0.7 : 1 })}>
        <Text style={{ color: colors.text, fontWeight: '700' }}>Cancel appointment</Text>
      </Pressable>
    </View>)}
  </View>;
}
