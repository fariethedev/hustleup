import React, { useCallback, useRef, useState } from 'react';
import { Alert, Image, Pressable, RefreshControl, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSelector } from 'react-redux';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import QRCode from 'react-native-qrcode-svg';
import { ticketsApi } from '../../src/api/client';
import { useRemote } from '../../src/hooks/useRemote';
import { BackButton, Notice, usePalette } from '../../src/components/native/Kit';
import { Feather } from '../../src/components/native/Icon';
import { mediaUrl } from '../../src/utils/media';
import { ticketDate, ticketStatus } from '../../src/utils/tickets';
import { errorMessage, money } from '../../src/utils/marketplace';
import { TearLine, countdown } from '../../src/components/native/TicketParts';

const STATUS_TONE = { VALID: '#16A34A', CHECKED_IN: '#7D39EB', CANCELLED: '#B42332' };

/** One ticket, laid out like a boarding pass: event header, details, tear line, big code. */
export default function TicketDetail() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const user = useSelector(s => s.auth.user);
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const fetcher = useCallback(async () => (await ticketsApi.getById(id)).data, [id]);
  const { data: ticket, loading, error, reload } = useRemote(fetcher);
  const [busy, setBusy] = useState(false);
  const [qrError, setQrError] = useState(false);
  const [now] = useState(() => Date.now());
  const locked = useRef(false);
  const join = async () => {
    if (locked.current) return;
    locked.current = true; setBusy(true);
    try { await ticketsApi.checkInSelf(id); await reload(); }
    catch (e) { Alert.alert('Could not check in', errorMessage(e, 'Please try again.')); }
    finally { locked.current = false; setBusy(false); }
  };
  const owner = ticket?.ownerId === user?.id;
  const usable = ticket?.status === 'VALID';
  const tone = STATUS_TONE[ticket?.status] || c.muted;
  const qrSize = Math.max(150, Math.min(250, width - 120));
  const soon = ticket ? countdown(ticket.eventStartsAt, now) : null;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 60 }} refreshControl={<RefreshControl refreshing={loading && !!ticket} onRefresh={reload} tintColor={c.purple} />}>
        <View style={{ height: 210 + insets.top, backgroundColor: c.purpleSoft }}>
          {ticket?.eventImageUrl ? <Image source={{ uri: mediaUrl(ticket.eventImageUrl) }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
            : <LinearGradient colors={[c.purple, '#4C1D95']} style={{ flex: 1 }} />}
          <LinearGradient colors={['#00000080', 'transparent', '#000000A0']} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
          <View style={{ position: 'absolute', top: insets.top + 8, left: 14 }}><BackButton overlay fallback="/tickets" /></View>
        </View>

        {!!error && <View style={{ padding: 16 }}><Notice message={error} onRetry={reload} /></View>}
        {!ticket ? <View style={{ padding: 16 }}><Notice loading={loading} message={loading ? 'Loading ticket…' : 'Ticket unavailable.'} /></View> : (
          <View style={{ marginHorizontal: 16, marginTop: -60, borderRadius: 24, backgroundColor: c.card, borderWidth: 1, borderColor: c.line,
            shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 4 }}>
            <View style={{ padding: 18, gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 26, borderRadius: 13, backgroundColor: tone + '1F' }}>
                  <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: tone }} />
                  <Text style={{ color: tone, fontSize: 12, fontWeight: '800' }}>{ticketStatus(ticket.status)}</Text>
                </View>
                {!!soon && <View style={{ paddingHorizontal: 10, height: 26, borderRadius: 13, backgroundColor: c.lime, justifyContent: 'center' }}><Text style={{ color: c.onLime, fontSize: 12, fontWeight: '800' }}>{soon}</Text></View>}
              </View>
              <Text style={{ color: c.text, fontSize: 22, fontWeight: '800', lineHeight: 28 }}>{ticket.eventTitle}</Text>
              {!!ticket.organiserName && <Text style={{ color: c.muted, fontSize: 13 }}>Hosted by {ticket.organiserName}</Text>}
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 18, gap: 14, paddingBottom: 14 }}>
              {[['calendar', 'When', ticketDate(ticket.eventStartsAt)], ['map-pin', 'Where', ticket.eventVenue || ticket.eventCity || 'To be announced'],
                ['user', 'Admits', ticket.ownerName], ['credit-card', 'Paid', ticket.pricePaid == null ? null : Number(ticket.pricePaid) === 0 ? 'Free' : money(ticket.pricePaid, ticket.currency)]]
                .filter(([, , v]) => v).map(([icon, label, value]) => (
                  <View key={label} style={{ flexBasis: '45%', flexGrow: 1, gap: 3 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><Feather name={icon} size={12} color={c.muted} /><Text style={{ color: c.muted, fontSize: 12 }}>{label}</Text></View>
                    <Text style={{ color: c.text, fontSize: 14, fontWeight: '700' }}>{value}</Text>
                  </View>
                ))}
            </View>

            <TearLine c={c} />

            <View style={{ alignItems: 'center', gap: 12, padding: 18, paddingTop: 10 }}>
              {owner && usable && ticket.qrPayload && !qrError ? (
                <View accessibilityLabel="Private admission QR code" style={{ backgroundColor: '#FFF', padding: 14, borderRadius: 18, borderWidth: 1, borderColor: c.line }}>
                  <QRCode value={ticket.qrPayload} size={qrSize} ecl="M" quietZone={6} onError={() => setQrError(true)} />
                </View>
              ) : (
                <View style={{ width: qrSize, height: qrSize * 0.55, borderRadius: 18, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center', padding: 16, gap: 8 }}>
                  <Feather name={ticket.status === 'CHECKED_IN' ? 'circle-check' : ticket.status === 'CANCELLED' ? 'circle-x' : 'lock'} size={28} color={tone} />
                  <Text style={{ color: c.text, fontSize: 14, fontWeight: '700', textAlign: 'center' }}>
                    {ticket.status === 'CHECKED_IN' ? 'You are in. Have a good one.' : ticket.status === 'CANCELLED' ? 'This ticket is void.' : owner ? 'Code unavailable, show the ticket code below.' : 'Only the ticket holder can see the code.'}
                  </Text>
                </View>
              )}
              {owner && <Text selectable style={{ color: c.text, fontSize: 22, fontWeight: '900', letterSpacing: 3 }}>{ticket.ticketCode}</Text>}
              {ticket.ticketsInBooking > 1 && <Text style={{ color: c.muted, fontSize: 13 }}>Ticket {ticket.ticketNumber} of {ticket.ticketsInBooking}</Text>}
              {owner && usable && <Text style={{ color: c.muted, fontSize: 12, textAlign: 'center' }}>Turn your screen brightness up at the door. Keep this code to yourself: anyone who scans it can take your place.</Text>}
            </View>
          </View>
        )}

        {!!ticket && <View style={{ padding: 16, gap: 10 }}>
          {owner && usable && <Pressable disabled={!!error || loading || busy} accessibilityRole="button"
            onPress={() => Alert.alert('Join the event?', 'This marks your ticket as used. At a staffed door, let the organiser scan your code instead.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Join event', onPress: join }])}
            style={({ pressed }) => ({ height: 50, borderRadius: 25, backgroundColor: c.lime, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: busy ? 0.6 : pressed ? 0.85 : 1 })}>
            <Feather name="log-in" size={17} color={c.onLime} /><Text style={{ color: c.onLime, fontWeight: '800', fontSize: 15 }}>{busy ? 'Checking in…' : 'Check myself in'}</Text>
          </Pressable>}
          {ticket.organiserId === user?.id && <Pressable onPress={() => router.push('/events/' + ticket.listingId + '/door')} accessibilityRole="button"
            style={{ height: 48, borderRadius: 24, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <Feather name="scan-line" size={17} color={c.text} /><Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>Open door scanner</Text>
          </Pressable>}
          <Pressable onPress={() => router.push('/listing/' + ticket.listingId)} accessibilityRole="button"
            style={{ height: 48, borderRadius: 24, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <Feather name="calendar" size={17} color={c.text} /><Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>Event details</Text>
          </Pressable>
          {ticket.status === 'CANCELLED' && <Text style={{ color: c.muted, fontSize: 13, textAlign: 'center' }}>If that is wrong, message the organiser.</Text>}
        </View>}
      </ScrollView>
    </View>
  );
}
