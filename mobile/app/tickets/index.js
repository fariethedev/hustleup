import React, { useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, RefreshControl, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '../../src/components/native/Icon';
import { ticketsApi } from '../../src/api/client';
import { useRemote } from '../../src/hooks/useRemote';
import { Notice, Screen, usePalette } from '../../src/components/native/Kit';
import { mediaUrl } from '../../src/utils/media';
import { ticketIsPast, ticketStatus } from '../../src/utils/tickets';
import { TearLine, countdown } from '../../src/components/native/TicketParts';

const fetchTickets = async () => (await ticketsApi.my()).data;

const STATUS_TONE = { VALID: ['#16A34A', 'check-circle'], CHECKED_IN: ['#7D39EB', 'log-in'], CANCELLED: ['#B42332', 'circle-x'] };

function TicketCard({ ticket, onPress, now }) {
  const c = usePalette();
  const d = new Date(ticket.eventStartsAt);
  const valid = Number.isFinite(d.getTime());
  const soon = countdown(ticket.eventStartsAt, now);
  const [tone, icon] = STATUS_TONE[ticket.status] || [c.muted, 'ticket'];
  const past = ticketIsPast(ticket, now);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`Ticket for ${ticket.eventTitle}, ${ticketStatus(ticket.status)}`}
      style={({ pressed }) => ({ borderRadius: 22, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, overflow: 'hidden', opacity: past ? (pressed ? 0.7 : 0.82) : pressed ? 0.9 : 1 })}>
      <View style={{ height: 130, backgroundColor: c.purpleSoft }}>
        {ticket.eventImageUrl ? <Image source={{ uri: mediaUrl(ticket.eventImageUrl) }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
          : <LinearGradient colors={[c.purple, '#4C1D95']} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Feather name="ticket" size={34} color="#FFF" /></LinearGradient>}
        <LinearGradient colors={['transparent', '#000000B0']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 80 }} />
        {!!soon && <View style={{ position: 'absolute', top: 12, left: 12, paddingHorizontal: 10, height: 26, borderRadius: 13, backgroundColor: c.lime, justifyContent: 'center' }}><Text style={{ color: c.onLime, fontSize: 12, fontWeight: '800' }}>{soon}</Text></View>}
        <Text numberOfLines={2} style={{ position: 'absolute', left: 14, right: 14, bottom: 10, color: '#FFF', fontSize: 18, fontWeight: '800', lineHeight: 23 }}>{ticket.eventTitle}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 14, padding: 14 }}>
        <View style={{ width: 54, borderRadius: 14, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center', paddingVertical: 6 }}>
          <Text style={{ color: c.purple, fontSize: 11, fontWeight: '800', textTransform: 'uppercase' }}>{valid ? d.toLocaleDateString([], { month: 'short' }) : 'TBA'}</Text>
          <Text style={{ color: c.text, fontSize: 22, fontWeight: '900', lineHeight: 26 }}>{valid ? d.getDate() : '–'}</Text>
        </View>
        <View style={{ flex: 1, gap: 3, justifyContent: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Feather name="clock" size={13} color={c.muted} /><Text style={{ color: c.text, fontSize: 13, fontWeight: '600' }}>{valid ? d.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : 'Time to be announced'}</Text></View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Feather name="map-pin" size={13} color={c.muted} /><Text numberOfLines={1} style={{ color: c.muted, fontSize: 13, flex: 1 }}>{ticket.eventVenue || ticket.eventCity || 'Venue to be announced'}</Text></View>
        </View>
      </View>
      <TearLine c={c} />
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingTop: 4, paddingBottom: 14, gap: 8 }}>
        <Feather name={icon} size={15} color={tone} />
        <Text style={{ color: tone, fontSize: 13, fontWeight: '800', flex: 1 }}>{ticketStatus(ticket.status)}{ticket.ticketsInBooking > 1 ? `  ·  ${ticket.ticketNumber} of ${ticket.ticketsInBooking}` : ''}</Text>
        {ticket.status === 'VALID' && !past && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 36, borderRadius: 18, backgroundColor: c.lime }}>
          <Feather name="qr-code" size={15} color={c.onLime} /><Text style={{ color: c.onLime, fontWeight: '800', fontSize: 13 }}>Show ticket</Text>
        </View>}
      </View>
    </Pressable>
  );
}

export default function Tickets() {
  const router = useRouter();
  const c = usePalette();
  const { data, loading, error, reload } = useRemote(fetchTickets);
  const [past, setPast] = useState(false);
  const [now] = useState(() => Date.now());
  const all = data || [];
  const counts = { upcoming: all.filter(t => !ticketIsPast(t, now)).length, past: all.filter(t => ticketIsPast(t, now)).length };
  const rows = all.filter(t => ticketIsPast(t, now) === past)
    .sort((a, b) => (past ? -1 : 1) * ((Date.parse(a.eventStartsAt) || 0) - (Date.parse(b.eventStartsAt) || 0)));

  return (
    <Screen back title="My tickets" scroll={false}>
      <FlatList
        data={rows}
        keyExtractor={item => String(item.id)}
        contentContainerStyle={{ padding: 16, paddingBottom: 150, gap: 14 }}
        refreshControl={<RefreshControl refreshing={loading && !!data} onRefresh={reload} tintColor={c.purple} />}
        ListHeaderComponent={
          <View style={{ gap: 14, marginBottom: 2 }}>
            <View>
              <Text style={{ color: c.text, fontSize: 24, fontWeight: '800' }}>My tickets</Text>
              <Text style={{ color: c.muted, fontSize: 14 }}>Show the code at the door. It works offline once opened.</Text>
            </View>
            <View style={{ flexDirection: 'row', padding: 4, borderRadius: 16, backgroundColor: c.soft }} accessibilityRole="tablist">
              {[[false, 'Upcoming', counts.upcoming], [true, 'Past & used', counts.past]].map(([value, label, count]) => {
                const on = past === value;
                return <Pressable key={label} onPress={() => setPast(value)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                  style={{ flex: 1, height: 42, borderRadius: 12, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.card : 'transparent' }}>
                  <Text style={{ color: on ? c.text : c.muted, fontWeight: '700', fontSize: 14 }}>{label}</Text>
                  {count > 0 && <Text style={{ color: c.muted, fontWeight: '700', fontSize: 12 }}>{count}</Text>}
                </Pressable>;
              })}
            </View>
            {!!error && <Notice message={error} onRetry={reload} />}
          </View>
        }
        ListEmptyComponent={loading && !data ? <ActivityIndicator color={c.purple} style={{ marginTop: 40 }} /> : (
          <View style={{ alignItems: 'center', gap: 8, padding: 30, borderRadius: 22, backgroundColor: c.card, borderWidth: 1, borderColor: c.line }}>
            <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.purpleSoft, alignItems: 'center', justifyContent: 'center' }}><Feather name="ticket" size={30} color={c.purple} /></View>
            <Text style={{ color: c.text, fontSize: 16, fontWeight: '800' }}>{past ? 'No past tickets yet' : 'No upcoming tickets'}</Text>
            <Text style={{ color: c.muted, fontSize: 13, textAlign: 'center' }}>{past ? 'Events you have been to show up here.' : 'Find something on this week and your tickets will land here.'}</Text>
            {!past && <Pressable onPress={() => router.push({ pathname: '/(tabs)/explore', params: { tab: 'listings', category: 'EVENT' } })} style={{ marginTop: 6, paddingHorizontal: 22, height: 44, borderRadius: 22, backgroundColor: c.lime, justifyContent: 'center' }}>
              <Text style={{ color: c.onLime, fontWeight: '800', fontSize: 14 }}>Browse events</Text>
            </Pressable>}
          </View>
        )}
        renderItem={({ item }) => <TicketCard ticket={item} now={now} onPress={() => router.push('/tickets/' + item.id)} />}
      />
    </Screen>
  );
}
