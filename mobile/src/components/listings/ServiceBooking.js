import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '../native/Icon';
import { usePalette } from '../native/Kit';
import { availabilityApi, bookingsApi } from '../../api/client';
import { errorMessage, money } from '../../utils/marketplace';

export const SERVICE_TYPES = ['HAIR_BEAUTY', 'SKILL'];
const PAY = [['IN_APP', 'Pay now', 'Card, held until done'], ['AFTER', 'Pay after', 'Card, once it is done'], ['CASH', 'Cash', 'At the appointment']];
const REQUEST_TIMES = Array.from({ length: 26 }, (_, i) => [8 + Math.floor(i / 2), i % 2 ? 30 : 0]); // 08:00–20:30
const pad = n => String(n).padStart(2, '0');
const localIso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const dayKey = d => d.toDateString();
const hm = d => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** The service menu a seller saved on the listing (meta.services), if any. */
export function readServices(meta) {
  try {
    const parsed = typeof meta === 'string' ? JSON.parse(meta || '{}') : meta || {};
    return (Array.isArray(parsed.services) ? parsed.services : [])
      .map(s => ({ name: String(s?.name || '').trim(), price: Number(s?.price), durationMins: Number(s?.durationMins) > 0 ? Number(s.durationMins) : null }))
      .filter(s => s.name && Number.isFinite(s.price) && s.price >= 0);
  } catch { return []; }
}

function Chip({ label, sub, on, onPress, disabled, c, wide }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="radio" accessibilityState={{ checked: on, disabled }}
      style={{ paddingHorizontal: 12, paddingVertical: sub ? 8 : 0, minHeight: 40, justifyContent: 'center', borderRadius: 14, flexGrow: wide ? 1 : 0, flexBasis: wide ? '30%' : 'auto',
        backgroundColor: on ? c.lime : c.card, borderWidth: 1, borderColor: on ? c.lime : c.line, opacity: disabled ? 0.35 : 1 }}>
      <Text style={{ color: on ? c.onLime : c.text, fontWeight: '700', fontSize: 13 }}>{label}</Text>
      {!!sub && <Text style={{ color: on ? c.onLime : c.muted, fontSize: 11, marginTop: 1 }}>{sub}</Text>}
    </Pressable>
  );
}

/** A month calendar: days with openings are tappable, everything else is greyed out. */
function MonthCalendar({ month, onMonth, selected, onSelect, isOpen, c, minMonth, maxMonth }) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const lead = (first.getDay() + 6) % 7; // Monday first
  const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: count }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1))];
  const canPrev = month > minMonth;
  const canNext = month < maxMonth;
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Pressable onPress={() => canPrev && onMonth(-1)} disabled={!canPrev} hitSlop={10} accessibilityLabel="Previous month" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center', opacity: canPrev ? 1 : 0.3 }}><Feather name="chevron-left" size={20} color={c.text} /></Pressable>
        <Text style={{ flex: 1, textAlign: 'center', color: c.text, fontSize: 16, fontWeight: '800' }}>{month.toLocaleDateString([], { month: 'long', year: 'numeric' })}</Text>
        <Pressable onPress={() => canNext && onMonth(1)} disabled={!canNext} hitSlop={10} accessibilityLabel="Next month" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center', opacity: canNext ? 1 : 0.3 }}><Feather name="chevron-right" size={20} color={c.text} /></Pressable>
      </View>
      <View style={{ flexDirection: 'row' }}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <Text key={i} style={{ flex: 1, textAlign: 'center', color: c.muted, fontSize: 12, fontWeight: '700' }}>{d}</Text>)}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {cells.map((d, i) => {
          if (!d) return <View key={`e${i}`} style={{ width: `${100 / 7}%`, aspectRatio: 1 }} />;
          const open = isOpen(d);
          const on = selected && dayKey(d) === dayKey(selected);
          const today = dayKey(d) === dayKey(new Date());
          return (
            <View key={dayKey(d)} style={{ width: `${100 / 7}%`, aspectRatio: 1, padding: 3 }}>
              <Pressable disabled={!open} onPress={() => onSelect(d)} accessibilityRole="button" accessibilityState={{ selected: on, disabled: !open }}
                accessibilityLabel={`${d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}${open ? '' : ', unavailable'}`}
                style={{ flex: 1, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.lime : open ? c.purpleSoft : 'transparent', borderWidth: today && !on ? 1 : 0, borderColor: c.line }}>
                <Text style={{ color: on ? c.onLime : open ? c.text : c.line, fontWeight: open ? '800' : '500', fontSize: 14 }}>{d.getDate()}</Text>
              </Pressable>
            </View>
          );
        })}
      </View>
    </View>
  );
}

/**
 * Booking a service. The page shows one card with the next opening and a "Book an
 * appointment" button; the button opens a sheet with a calendar, that day's times and how
 * to pay. When the seller has opened no times, the same sheet sends a request instead.
 */
export function ServiceBooking({ listing, user, onBooked }) {
  const c = usePalette();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const services = useMemo(() => readServices(listing.meta), [listing.meta]);
  const [service, setService] = useState(services[0]?.name || null);
  const [slots, setSlots] = useState(null);
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(null);
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [slotId, setSlotId] = useState(null);
  const [reqTime, setReqTime] = useState(null);
  const [pay, setPay] = useState('IN_APP');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => availabilityApi.listByListing(listing.id)
    .then(r => setSlots((r.data || []).filter(s => !s.booked && new Date(s.startTime) > new Date()).sort((a, b) => new Date(a.startTime) - new Date(b.startTime))))
    .catch(() => setSlots([])), [listing.id]);
  useEffect(() => { load(); }, [load]);

  const chosen = services.find(s => s.name === service);
  const price = chosen ? chosen.price : Number(listing.price);
  const requestMode = slots !== null && slots.length === 0;
  const openDays = useMemo(() => new Set((slots || []).map(s => dayKey(new Date(s.startTime)))), [slots]);
  const { minMonth, maxMonth, lastDay } = useMemo(() => {
    const now = new Date();
    const last = new Date(now); last.setDate(last.getDate() + 60);
    const lastSlot = slots?.length ? new Date(slots[slots.length - 1].startTime) : last;
    const end = requestMode ? last : lastSlot;
    return { minMonth: new Date(now.getFullYear(), now.getMonth(), 1), maxMonth: new Date(end.getFullYear(), end.getMonth(), 1), lastDay: last };
  }, [slots, requestMode]);
  const isOpen = useCallback((d) => {
    if (requestMode) { const t = new Date(); t.setHours(0, 0, 0, 0); return d > t && d <= lastDay; }
    return openDays.has(dayKey(d));
  }, [requestMode, openDays, lastDay]);
  const daySlots = (slots || []).filter(s => day && dayKey(new Date(s.startTime)) === dayKey(day));
  const next = slots?.[0] ? new Date(slots[0].startTime) : null;
  const ready = !!day && (requestMode || !!slotId);

  const start = () => {
    if (!user) { router.push('/login'); return; }
    const first = next ? new Date(next.getFullYear(), next.getMonth(), next.getDate()) : null;
    setDay(first); setSlotId(null); setReqTime(null);
    if (first) setMonth(new Date(first.getFullYear(), first.getMonth(), 1));
    setOpen(true);
  };

  const book = async () => {
    setBusy(true);
    try {
      let scheduledAt;
      if (requestMode) { const d = new Date(day); const [h, m] = reqTime || [12, 0]; d.setHours(h, m, 0, 0); scheduledAt = localIso(d); }
      const { data } = await bookingsApi.create({
        listingId: listing.id, paymentMethod: pay,
        ...(service ? { service } : {}),
        ...(requestMode ? { scheduledAt } : { availabilitySlotId: slotId }),
      });
      setOpen(false);
      if (!requestMode && pay === 'IN_APP' && data?.id) {
        const { data: session } = await bookingsApi.checkoutSession(data.id);
        const url = session?.checkoutUrl || session?.url;
        if (url) await WebBrowser.openBrowserAsync(url);
      } else {
        Alert.alert(requestMode ? 'Request sent' : 'Appointment booked',
          requestMode ? 'The seller will confirm your time. You will get a notification.'
            : pay === 'CASH' ? 'See you there. Pay the seller in cash at the appointment.' : 'See you there. You will pay in the app after the appointment.');
      }
      setSlotId(null); load(); onBooked?.(data);
      router.push({ pathname: '/profile/orders', params: data?.id ? { bookingId: String(data.id) } : {} });
    } catch (e) { Alert.alert('Could not book', errorMessage(e, 'Please pick another time.')); }
    finally { setBusy(false); }
  };

  return (
    <View style={{ gap: 12, padding: 14, borderRadius: 18, backgroundColor: c.card, borderWidth: 1, borderColor: c.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: c.purpleSoft, alignItems: 'center', justifyContent: 'center' }}><Feather name="calendar" size={20} color={c.purple} /></View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.text, fontSize: 16, fontWeight: '800' }}>Book an appointment</Text>
          <Text style={{ color: c.muted, fontSize: 13 }}>
            {slots === null ? 'Checking availability…' : next ? `Next opening ${next.toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : 'Request a day and time'}
          </Text>
        </View>
      </View>
      <Pressable onPress={start} disabled={slots === null} accessibilityRole="button"
        style={({ pressed }) => ({ height: 50, borderRadius: 25, backgroundColor: c.lime, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, opacity: slots === null ? 0.5 : pressed ? 0.85 : 1 })}>
        <Feather name="calendar-check" size={17} color={c.onLime} />
        <Text style={{ color: c.onLime, fontWeight: '800', fontSize: 15 }}>{requestMode ? 'Request an appointment' : 'Book an appointment'}</Text>
      </Pressable>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#00000066' }}>
          <Pressable style={{ flex: 1 }} onPress={() => setOpen(false)} accessibilityLabel="Close" />
          <View style={{ maxHeight: '92%', backgroundColor: c.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 14) }}>
            <View style={{ alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: c.line, marginBottom: 8 }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingBottom: 6 }}>
              <Text style={{ flex: 1, color: c.text, fontSize: 19, fontWeight: '800' }}>{requestMode ? 'Request an appointment' : 'Book an appointment'}</Text>
              <Pressable onPress={() => setOpen(false)} hitSlop={10} accessibilityLabel="Close" style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' }}><Feather name="x" size={17} color={c.text} /></Pressable>
            </View>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 10, gap: 16 }}>
              {services.length > 1 && <View style={{ gap: 8 }}>
                <Text style={{ color: c.muted, fontSize: 13, fontWeight: '700' }}>Service</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {services.map(s => <Chip key={s.name} c={c} label={s.name} sub={`${money(s.price, listing.currency)}${s.durationMins ? ` · ${s.durationMins} min` : ''}`} on={s.name === service} onPress={() => setService(s.name)} />)}
                </ScrollView>
              </View>}

              <MonthCalendar month={month} onMonth={d => setMonth(m => new Date(m.getFullYear(), m.getMonth() + d, 1))} selected={day}
                onSelect={d => { setDay(d); setSlotId(null); setReqTime(null); }} isOpen={isOpen} c={c} minMonth={minMonth} maxMonth={maxMonth} />

              {!!day && <View style={{ gap: 8 }}>
                <Text style={{ color: c.muted, fontSize: 13, fontWeight: '700' }}>
                  {day.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })} · {requestMode ? 'preferred time' : `${daySlots.length} time${daySlots.length === 1 ? '' : 's'} open`}
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {requestMode
                    ? REQUEST_TIMES.map(t => <Chip key={t.join(':')} c={c} label={`${pad(t[0])}:${pad(t[1])}`} on={!!reqTime && reqTime[0] === t[0] && reqTime[1] === t[1]} onPress={() => setReqTime(t)} />)
                    : daySlots.map(sl => <Chip key={sl.id} c={c} label={hm(new Date(sl.startTime))} on={slotId === sl.id} onPress={() => setSlotId(sl.id)} />)}
                </ScrollView>
              </View>}

              <View style={{ gap: 8 }}>
                <Text style={{ color: c.muted, fontSize: 13, fontWeight: '700' }}>How would you like to pay?</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {PAY.map(([v, l, sub]) => <Chip key={v} c={c} wide label={l} sub={sub} on={pay === v} onPress={() => setPay(v)} />)}
                </View>
              </View>

              <Pressable onPress={book} disabled={!ready || busy} accessibilityRole="button"
                style={({ pressed }) => ({ height: 52, borderRadius: 26, backgroundColor: c.lime, alignItems: 'center', justifyContent: 'center', opacity: !ready || busy ? 0.45 : pressed ? 0.85 : 1 })}>
                {busy ? <ActivityIndicator color={c.onLime} /> : <Text style={{ color: c.onLime, fontWeight: '800', fontSize: 15 }}>
                  {!day ? 'Pick a day' : requestMode ? 'Send request' : !slotId ? 'Pick a time' : pay === 'IN_APP' ? `Book and pay ${money(price, listing.currency)}` : `Book · ${money(price, listing.currency)}`}
                </Text>}
              </Pressable>
              {requestMode && <Text style={{ color: c.muted, fontSize: 12, textAlign: 'center' }}>The seller has not opened times yet, so they will confirm your request.</Text>}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

/** For the seller: the times customers can book, and a sheet to open more. */
export function ServiceTimes({ listing }) {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const services = useMemo(() => readServices(listing.meta), [listing.meta]);
  const duration = services[0]?.durationMins || 60;
  const [slots, setSlots] = useState([]);
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(0);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => availabilityApi.listByListing(listing.id).then(r => setSlots((r.data || []).filter(s => new Date(s.startTime) > new Date()))).catch(() => {}), [listing.id]);
  useEffect(() => { load(); }, [load]);
  const { days, soonest } = useMemo(() => {
    const now = new Date();
    return { soonest: now.getTime() + 15 * 60000, days: Array.from({ length: 21 }, (_, i) => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + i); return d; }) };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const taken = slots.map(s => new Date(s.startTime).getTime());
  const save = async () => {
    setBusy(true);
    try {
      for (const t of [...picked].sort()) await availabilityApi.create(listing.id, localIso(new Date(t)), localIso(new Date(t + duration * 60000)));
      setPicked([]); setOpen(false); load();
    } catch (e) { Alert.alert('Could not add times', errorMessage(e)); }
    finally { setBusy(false); }
  };
  const remove = s => Alert.alert('Remove this time?', new Date(s.startTime).toLocaleString(), [{ text: 'Keep', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => availabilityApi.remove(s.id).then(load).catch(e => Alert.alert('Could not remove', errorMessage(e))) }]);
  const open_ = slots.filter(s => !s.booked);
  const booked = slots.filter(s => s.booked);

  return (
    <View style={{ gap: 10, padding: 14, borderRadius: 18, backgroundColor: c.card, borderWidth: 1, borderColor: c.line }}>
      <Text style={{ color: c.text, fontSize: 17, fontWeight: '800' }}>Your bookable times</Text>
      <Text style={{ color: c.muted, fontSize: 13 }}>{open_.length} open · {booked.length} booked. Customers can only book times you open here.</Text>
      {open_.length > 0 && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {open_.slice(0, 18).map(s => <Pressable key={s.id} onLongPress={() => remove(s)} accessibilityHint="Long press to remove"
          style={{ paddingHorizontal: 10, height: 32, borderRadius: 16, backgroundColor: c.soft, justifyContent: 'center' }}>
          <Text style={{ color: c.text, fontSize: 12, fontWeight: '600' }}>{new Date(s.startTime).toLocaleString([], { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</Text>
        </Pressable>)}
      </View>}
      <Pressable onPress={() => { setOpen(true); setDay(0); setPicked([]); }} accessibilityRole="button"
        style={({ pressed }) => ({ height: 46, borderRadius: 23, backgroundColor: c.lime, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, opacity: pressed ? 0.85 : 1 })}>
        <Feather name="calendar-plus" size={16} color={c.onLime} /><Text style={{ color: c.onLime, fontWeight: '800', fontSize: 15 }}>Add times</Text>
      </Pressable>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#00000066' }}>
          <Pressable style={{ flex: 1 }} onPress={() => setOpen(false)} />
          <View style={{ backgroundColor: c.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 18, paddingBottom: Math.max(insets.bottom, 16), gap: 12, maxHeight: '88%' }}>
            <Text style={{ color: c.text, fontSize: 19, fontWeight: '800' }}>Open times</Text>
            <Text style={{ color: c.muted, fontSize: 13 }}>Pick a day, then tap every time you can take a booking ({duration} min each).</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {days.map((d, i) => {
                const on = i === day;
                return <Pressable key={i} onPress={() => setDay(i)} style={{ width: 56, paddingVertical: 8, borderRadius: 14, alignItems: 'center', backgroundColor: on ? c.lime : c.card, borderWidth: 1, borderColor: on ? c.lime : c.line }}>
                  <Text style={{ color: on ? c.onLime : c.muted, fontSize: 11, fontWeight: '700' }}>{i === 0 ? 'Today' : d.toLocaleDateString([], { weekday: 'short' })}</Text>
                  <Text style={{ color: on ? c.onLime : c.text, fontSize: 17, fontWeight: '900' }}>{d.getDate()}</Text>
                </Pressable>;
              })}
            </ScrollView>
            <ScrollView style={{ maxHeight: 280 }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {Array.from({ length: 30 }, (_, i) => [7 + Math.floor(i / 2), i % 2 ? 30 : 0]).map(t => {
                const d = new Date(days[day]); d.setHours(t[0], t[1], 0, 0); const ms = d.getTime();
                const past = ms < soonest; const already = taken.includes(ms); const on = picked.includes(ms);
                return <Pressable key={t.join(':')} disabled={past || already} onPress={() => setPicked(p => (p.includes(ms) ? p.filter(x => x !== ms) : [...p, ms]))}
                  style={{ width: '23%', height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', opacity: past ? 0.3 : 1, backgroundColor: on ? c.lime : already ? c.purpleSoft : c.card, borderWidth: 1, borderColor: on ? c.lime : c.line }}>
                  <Text style={{ color: on ? c.onLime : already ? c.purple : c.text, fontWeight: '700', fontSize: 13 }}>{pad(t[0])}:{pad(t[1])}</Text>
                </Pressable>;
              })}
            </ScrollView>
            <Pressable onPress={save} disabled={!picked.length || busy} style={{ height: 50, borderRadius: 25, backgroundColor: c.lime, alignItems: 'center', justifyContent: 'center', opacity: !picked.length || busy ? 0.45 : 1 }}>
              {busy ? <ActivityIndicator color={c.onLime} /> : <Text style={{ color: c.onLime, fontWeight: '800', fontSize: 15 }}>{picked.length ? `Add ${picked.length} time${picked.length === 1 ? '' : 's'}` : 'Tap times to add them'}</Text>}
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}
