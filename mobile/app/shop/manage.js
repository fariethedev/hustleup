import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '../../src/components/native/Icon';
import { CropHost } from '../../src/components/native/ImageCropper';
import { shopsApi } from '../../src/api/client';
import { usePalette, BackButton } from '../../src/components/native/Kit';
import { errorMessage, money, needsPayouts } from '../../src/utils/marketplace';
import { promptPayouts } from '../../src/utils/payoutsPrompt';
import ShopAnnouncements from '../../src/components/listings/ShopAnnouncements';
import { mediaUrl, pickCroppedPhoto, uploadAsset } from '../../src/utils/media';
import WriteDescriptionButton from '../../src/components/listings/WriteDescriptionButton';

const DELIVERY = [['COURIER', 'Courier', 'truck'], ['PARCEL_LOCKER', 'Locker', 'package'], ['PICKUP', 'Pickup', 'map-pin'], ['DIGITAL', 'Digital', 'download']];
const DURATIONS = [15, 30, 45, 60, 90, 120];
const TIMES = Array.from({ length: 30 }, (_, i) => [7 + Math.floor(i / 2), i % 2 ? 30 : 0]); // 07:00–21:30
const pad = n => String(n).padStart(2, '0');
const localIso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const decimal = v => String(v ?? '').replace(',', '.');
const validPrice = v => /^\d+(\.\d{1,2})?$/.test(decimal(v));

/** Bottom sheet shell shared by the add/edit forms. */
function Sheet({ visible, title, onClose, children, c }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#00000066' }}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close" />
        <View style={{ maxHeight: '90%', backgroundColor: c.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 14) }}>
          <View style={{ alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: c.line, marginBottom: 8 }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingBottom: 6 }}>
            <Text style={{ flex: 1, color: c.text, fontSize: 19, fontWeight: '800' }}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close" style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' }}><Feather name="x" size={17} color={c.text} /></Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 6, paddingBottom: 8, gap: 12 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
      <CropHost />
    </Modal>
  );
}

function Field({ label, c, children, hint }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: c.text, fontSize: 13, fontWeight: '700' }}>{label}</Text>
      {children}
      {!!hint && <Text style={{ color: c.muted, fontSize: 12 }}>{hint}</Text>}
    </View>
  );
}

function Chip({ label, icon, on, onPress, c }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 13, height: 38, borderRadius: 19, backgroundColor: on ? c.lime : c.card, borderWidth: 1, borderColor: on ? c.lime : c.line }}>
      {!!icon && <Feather name={icon} size={14} color={on ? c.onLime : c.muted} />}
      <Text style={{ color: on ? c.onLime : c.text, fontSize: 13, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

function PrimaryButton({ label, onPress, busy, disabled, c, danger }) {
  return (
    <Pressable onPress={onPress} disabled={busy || disabled} accessibilityRole="button"
      style={({ pressed }) => ({ height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: danger ? 'transparent' : c.lime, borderWidth: danger ? 1 : 0, borderColor: c.danger, opacity: disabled ? 0.45 : pressed ? 0.85 : 1 })}>
      {busy ? <ActivityIndicator color={danger ? c.danger : c.onLime} /> : <Text style={{ color: danger ? c.danger : c.onLime, fontWeight: '800', fontSize: 15 }}>{label}</Text>}
    </Pressable>
  );
}

/** Everything a shop owner manages on mobile: products, services and times, shop details. */
export default function ManageShop() {
  const router = useRouter();
  const c = usePalette();
  const [shop, setShop] = useState(null);
  const [services, setServices] = useState([]);
  const [slotsBy, setSlotsBy] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [tab, setTab] = useState(null);
  const [details, setDetails] = useState(null);
  const [productForm, setProductForm] = useState(null); // { id?, name, price, stock, shippingMethod, shippingPrice, description, photo, imageUrl }
  const [serviceForm, setServiceForm] = useState(null);
  const [timesFor, setTimesFor] = useState(null); // service being given times
  const [day, setDay] = useState(0);
  const [picked, setPicked] = useState([]);

  const input = { color: c.text, borderWidth: 1, borderColor: c.line, borderRadius: 14, paddingHorizontal: 14, minHeight: 48, fontSize: 15, backgroundColor: c.card };

  const load = useCallback(async () => {
    try {
      const { data, status } = await shopsApi.mine();
      if (status === 204 || !data?.id) { router.replace('/shop/create'); return; }
      setShop(data);
      setDetails(d => d || { name: data.name || '', tagline: data.tagline || '', city: data.city || '', address: data.address || '', description: data.description || '' });
      if (data.appointmentBased) {
        const list = (await shopsApi.services(data.id)).data || [];
        setServices(list);
        const entries = await Promise.all(list.map(s => shopsApi.slots(data.id, s.id).then(r => [s.id, r.data || []]).catch(() => [s.id, []])));
        setSlotsBy(Object.fromEntries(entries));
      }
      setTab(t => t || (data.appointmentBased ? 'services' : 'products'));
    } catch (e) { Alert.alert('Could not load your shop', errorMessage(e)); }
    finally { setLoading(false); }
  }, [router]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const run = async (key, fn, done) => {
    setBusy(key);
    try { await fn(); await load(); if (done) Alert.alert(done); return true; }
    catch (e) { if (needsPayouts(e)) promptPayouts(router, () => setProductForm(null)); else Alert.alert('Something went wrong', errorMessage(e)); return false; }
    finally { setBusy(''); }
  };
  const uploadPhoto = async (asset) => {
    const fd = new FormData(); fd.append('file', uploadAsset(asset));
    return (await shopsApi.uploadMedia(shop.id, fd)).data.url;
  };

  // ── Products ──
  const openProduct = (p) => setProductForm(p ? {
    id: p.id, name: p.name || '', price: String(p.price ?? ''), stock: String(p.stockQuantity ?? 0), shippingMethod: p.shippingMethod || 'COURIER',
    shippingPrice: p.shippingPrice ? String(p.shippingPrice) : '', description: p.description || '', imageUrl: p.imageUrl, photo: null,
  } : { name: '', price: '', stock: '10', shippingMethod: 'COURIER', shippingPrice: '', description: '', photo: null });
  const pickProductPhoto = async () => {
    try { const a = await pickCroppedPhoto([1, 1]); if (a) setProductForm(f => ({ ...f, photo: a })); }
    catch (e) { Alert.alert('Photo access', e.message); }
  };
  const saveProduct = async () => {
    const f = productForm;
    if (!f.name.trim()) return Alert.alert('Name the product');
    if (!validPrice(f.price)) return Alert.alert('Check the price', 'Use a number like 25 or 25.50.');
    if (!f.photo && !f.imageUrl) return Alert.alert('Add a photo', 'Products with photos sell far better.');
    const ship = ['PICKUP', 'DIGITAL'].includes(f.shippingMethod) ? 0 : Number(decimal(f.shippingPrice)) || 0;
    const ok = await run('product', async () => {
      const body = { name: f.name.trim(), price: Number(decimal(f.price)), currency: 'PLN', stockTracked: true, stockQuantity: Math.max(0, Number(f.stock) || 0),
        shippingMethod: f.shippingMethod, shippingPrice: ship, description: f.description.trim() || null, imageUrl: f.photo ? await uploadPhoto(f.photo) : f.imageUrl };
      if (f.id) await shopsApi.updateProduct(shop.id, f.id, body); else await shopsApi.addProduct(shop.id, body);
    });
    if (ok) setProductForm(null);
  };
  const deleteProduct = (p) => Alert.alert('Delete this product?', p.name, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { if (await run('del', () => shopsApi.deleteProduct(shop.id, p.id))) setProductForm(null); } }]);
  const nudgeStock = (p, delta) => run('stock-' + p.id, () => shopsApi.updateProduct(shop.id, p.id, { stockQuantity: Math.max(0, (p.stockQuantity || 0) + delta), stockTracked: true }));

  // ── Services and times ──
  const saveService = async () => {
    const f = serviceForm;
    if (!f.name.trim()) return Alert.alert('Name the service');
    if (!validPrice(f.price)) return Alert.alert('Check the price', 'Use a number like 60 or 59.99.');
    const ok = await run('service', () => shopsApi.addService(shop.id, { name: f.name.trim(), durationMinutes: f.minutes, price: Number(decimal(f.price)), currency: 'PLN', active: true }));
    if (ok) setServiceForm(null);
  };
  const deleteService = (svc) => Alert.alert('Delete this service?', svc.name, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => run('del', () => shopsApi.deleteService(shop.id, svc.id)) }]);
  const { days, soonest } = useMemo(() => {
    const now = new Date();
    return {
      soonest: now.getTime() + 15 * 60000,
      days: Array.from({ length: 21 }, (_, i) => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + i); return d; }),
    };
  }, [timesFor]); // eslint-disable-line react-hooks/exhaustive-deps
  const at = (i, [h, m]) => { const d = new Date(days[i]); d.setHours(h, m, 0, 0); return d; };
  const existing = timesFor ? (slotsBy[timesFor.id] || []).map(s => new Date(s.startTime).getTime()) : [];
  const toggleTime = (t) => setPicked(list => (list.some(x => x === t) ? list.filter(x => x !== t) : [...list, t]));
  const saveTimes = async () => {
    if (!picked.length) return;
    const svc = timesFor;
    const ok = await run('times', async () => {
      for (const t of [...picked].sort()) {
        const start = new Date(t); const end = new Date(t + (svc.durationMinutes || 60) * 60000);
        await shopsApi.addSlot(shop.id, svc.id, localIso(start), localIso(end));
      }
    }, `${picked.length} time${picked.length === 1 ? '' : 's'} added`);
    if (ok) { setTimesFor(null); setPicked([]); }
  };

  // ── Details ──
  const changeBanner = async () => {
    try { const a = await pickCroppedPhoto([16, 9]); if (a) run('banner', async () => shopsApi.update(shop.id, { bannerUrl: await uploadPhoto(a) })); }
    catch (e) { Alert.alert('Photo access', e.message); }
  };

  if (loading || !shop) return <SafeAreaView style={{ flex: 1, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={c.purple} /></SafeAreaView>;
  const products = shop.products || [];
  const tabs = [shop.appointmentBased && ['services', 'Services', services.length], ['products', 'Products', products.length], ['news', 'Updates'], ['details', 'Details']].filter(Boolean);
  const upcoming = id => (slotsBy[id] || []).filter(s => new Date(s.startTime) > new Date() && !s.booked);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={['top']}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 8 }}>
        <BackButton fallback="/dashboard" />
        <Text style={{ color: c.text, fontSize: 20, fontWeight: '800', flex: 1 }}>Your shop</Text>
        <Pressable onPress={() => router.push({ pathname: '/shop/[userId]', params: { userId: shop.ownerId, shopId: shop.id } })} accessibilityRole="button"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 40, borderRadius: 20, borderWidth: 1, borderColor: c.line, backgroundColor: c.card }}>
          <Feather name="eye" size={15} color={c.text} /><Text style={{ color: c.text, fontWeight: '700', fontSize: 13 }}>View</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 60, gap: 14 }} keyboardShouldPersistTaps="handled">
        {/* Summary */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 20, backgroundColor: c.card, borderWidth: 1, borderColor: c.line }}>
          <View style={{ width: 64, height: 64, borderRadius: 16, overflow: 'hidden', backgroundColor: c.purpleSoft, alignItems: 'center', justifyContent: 'center' }}>
            {shop.bannerUrl ? <Image source={{ uri: mediaUrl(shop.bannerUrl) }} style={{ width: '100%', height: '100%' }} /> : <Feather name="store" size={24} color={c.purple} />}
          </View>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ color: c.text, fontSize: 16, fontWeight: '800' }}>{shop.name}</Text>
            <Text style={{ color: c.muted, fontSize: 12 }}>{products.length} product{products.length === 1 ? '' : 's'}{shop.appointmentBased ? ` · ${services.length} service${services.length === 1 ? '' : 's'}` : ''}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: shop.published ? c.success : c.muted }} />
              <Text style={{ color: shop.published ? c.success : c.muted, fontSize: 12, fontWeight: '700' }}>{shop.published ? 'Live: customers can see it' : 'Hidden from customers'}</Text>
            </View>
          </View>
          <Switch value={!!shop.published} onValueChange={v => run('publish', () => shopsApi.update(shop.id, { published: v }))} trackColor={{ true: c.success, false: c.line }}
            accessibilityLabel={shop.published ? 'Hide shop' : 'Make shop live'} />
        </View>

        {/* Tabs */}
        <View style={{ flexDirection: 'row', padding: 4, borderRadius: 16, backgroundColor: c.soft }} accessibilityRole="tablist">
          {tabs.map(([key, label, count]) => {
            const on = tab === key;
            return <Pressable key={key} onPress={() => setTab(key)} accessibilityRole="tab" accessibilityState={{ selected: on }}
              style={{ flex: 1, height: 42, borderRadius: 12, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.card : 'transparent' }}>
              <Text style={{ color: on ? c.text : c.muted, fontWeight: '700', fontSize: 14 }}>{label}</Text>
              {count != null && <Text style={{ color: c.muted, fontSize: 12, fontWeight: '700' }}>{count}</Text>}
            </Pressable>;
          })}
        </View>

        {tab === 'products' && <>
          <Pressable onPress={() => openProduct(null)} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: 25, backgroundColor: c.lime, opacity: pressed ? 0.85 : 1 })}>
            <Feather name="plus" size={18} color={c.onLime} /><Text style={{ color: c.onLime, fontWeight: '800', fontSize: 15 }}>Add a product</Text>
          </Pressable>
          {!products.length && <View style={{ alignItems: 'center', gap: 6, padding: 28, borderRadius: 18, backgroundColor: c.card, borderWidth: 1, borderColor: c.line }}>
            <Feather name="package" size={26} color={c.muted} />
            <Text style={{ color: c.text, fontWeight: '800', fontSize: 15 }}>Your shelf is empty</Text>
            <Text style={{ color: c.muted, fontSize: 13, textAlign: 'center' }}>Add a photo, a price and how many you have. You can edit it any time.</Text>
          </View>}
          {products.map(p => {
            const low = p.stockTracked && (p.stockQuantity || 0) <= 3;
            return (
              <Pressable key={p.id} onPress={() => openProduct(p)} accessibilityRole="button" accessibilityLabel={`Edit ${p.name}`}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 18, backgroundColor: pressed ? c.soft : c.card, borderWidth: 1, borderColor: c.line })}>
                {p.imageUrl ? <Image source={{ uri: mediaUrl(p.imageUrl) }} style={{ width: 62, height: 62, borderRadius: 12 }} /> : <View style={{ width: 62, height: 62, borderRadius: 12, backgroundColor: c.soft }} />}
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ color: c.text, fontWeight: '800', fontSize: 15 }} numberOfLines={1}>{p.name}</Text>
                  <Text style={{ color: c.text, fontSize: 14, fontWeight: '700' }}>{money(p.price, p.currency)}</Text>
                  {p.stockTracked && <Text style={{ color: low ? '#B45309' : c.muted, fontSize: 12, fontWeight: low ? '700' : '500' }}>{(p.stockQuantity || 0) === 0 ? 'Sold out' : `${p.stockQuantity} in stock`}</Text>}
                </View>
                {p.stockTracked && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Pressable onPress={() => nudgeStock(p, -1)} disabled={!!busy || !p.stockQuantity} hitSlop={6} accessibilityLabel={`One less ${p.name} in stock`}
                    style={{ width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center', opacity: !p.stockQuantity ? 0.35 : 1 }}><Feather name="minus" size={14} color={c.text} /></Pressable>
                  <Pressable onPress={() => nudgeStock(p, 1)} disabled={!!busy} hitSlop={6} accessibilityLabel={`One more ${p.name} in stock`}
                    style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' }}>
                    {busy === 'stock-' + p.id ? <ActivityIndicator size="small" color={c.text} /> : <Feather name="plus" size={14} color={c.text} />}
                  </Pressable>
                </View>}
              </Pressable>
            );
          })}
        </>}

        {tab === 'services' && <>
          <Pressable onPress={() => setServiceForm({ name: '', minutes: 60, price: '' })} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: 25, backgroundColor: c.lime, opacity: pressed ? 0.85 : 1 })}>
            <Feather name="plus" size={18} color={c.onLime} /><Text style={{ color: c.onLime, fontWeight: '800', fontSize: 15 }}>Add a service</Text>
          </Pressable>
          {!services.length && <View style={{ alignItems: 'center', gap: 6, padding: 28, borderRadius: 18, backgroundColor: c.card, borderWidth: 1, borderColor: c.line }}>
            <Feather name="calendar" size={26} color={c.muted} />
            <Text style={{ color: c.text, fontWeight: '800', fontSize: 15 }}>No services yet</Text>
            <Text style={{ color: c.muted, fontSize: 13, textAlign: 'center' }}>Add what you offer, for example a 45-minute skin fade, then open times customers can book.</Text>
          </View>}
          {services.map(svc => {
            const open = upcoming(svc.id);
            return (
              <View key={svc.id} style={{ padding: 14, borderRadius: 18, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, gap: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View style={{ width: 42, height: 42, borderRadius: 12, backgroundColor: c.purpleSoft, alignItems: 'center', justifyContent: 'center' }}><Feather name="scissors" size={18} color={c.purple} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: c.text, fontWeight: '800', fontSize: 15 }}>{svc.name}</Text>
                    <Text style={{ color: c.muted, fontSize: 13 }}>{svc.durationMinutes} min · {money(svc.price, svc.currency)}</Text>
                  </View>
                  <Pressable onPress={() => deleteService(svc)} hitSlop={10} accessibilityLabel={`Delete ${svc.name}`} style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}><Feather name="trash-2" size={16} color={c.muted} /></Pressable>
                </View>
                <Text style={{ color: open.length ? c.text : c.muted, fontSize: 13, fontWeight: '600' }}>{open.length ? `${open.length} open time${open.length === 1 ? '' : 's'}` : 'No open times yet, so customers can only request a time.'}</Text>
                {open.length > 0 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {open.slice(0, 12).map(s => <View key={s.id} style={{ paddingHorizontal: 10, height: 30, borderRadius: 15, backgroundColor: c.soft, justifyContent: 'center' }}>
                    <Text style={{ color: c.text, fontSize: 12, fontWeight: '600' }}>{new Date(s.startTime).toLocaleString([], { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</Text>
                  </View>)}
                </ScrollView>}
                <Pressable onPress={() => { setTimesFor(svc); setDay(0); setPicked([]); }} accessibilityRole="button"
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 42, borderRadius: 21, borderWidth: 1, borderColor: c.line, opacity: pressed ? 0.7 : 1 })}>
                  <Feather name="calendar-plus" size={16} color={c.text} /><Text style={{ color: c.text, fontWeight: '700', fontSize: 14 }}>Add times</Text>
                </Pressable>
              </View>
            );
          })}
        </>}

        {tab === 'news' && <ShopAnnouncements shopId={shop.id} owner />}

        {tab === 'details' && details && <>
          <Pressable onPress={changeBanner} accessibilityRole="button" accessibilityLabel="Change cover photo" style={{ height: 160, borderRadius: 18, overflow: 'hidden', backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' }}>
            {!!shop.bannerUrl && <Image source={{ uri: mediaUrl(shop.bannerUrl) }} style={{ position: 'absolute', width: '100%', height: '100%' }} />}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 36, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.55)' }}>
              {busy === 'banner' ? <ActivityIndicator color="#FFF" size="small" /> : <Feather name="camera" size={15} color="#FFF" />}
              <Text style={{ color: '#FFF', fontWeight: '700', fontSize: 13 }}>{shop.bannerUrl ? 'Change cover photo' : 'Add a cover photo'}</Text>
            </View>
          </Pressable>
          <Field label="Shop name" c={c}><TextInput value={details.name} onChangeText={v => setDetails(d => ({ ...d, name: v }))} style={input} maxLength={80} /></Field>
          <Field label="Tagline" c={c} hint="One line customers see under your name."><TextInput value={details.tagline} onChangeText={v => setDetails(d => ({ ...d, tagline: v }))} placeholder="e.g. Fresh cuts, no waiting" placeholderTextColor={c.muted} style={input} maxLength={120} /></Field>
          <Field label="City" c={c}><TextInput value={details.city} onChangeText={v => setDetails(d => ({ ...d, city: v }))} placeholder="e.g. Lublin" placeholderTextColor={c.muted} style={input} /></Field>
          <Field label="Address" c={c} hint={shop.appointmentBased ? 'Where customers come for their appointment. Shown on your shop and on their booking.' : 'Shown on your shop, if customers can visit you.'}><TextInput value={details.address} onChangeText={v => setDetails(d => ({ ...d, address: v }))} placeholder="e.g. ul. Krakowskie Przedmieście 12/3" placeholderTextColor={c.muted} autoComplete="street-address" maxLength={300} style={input} /></Field>
          <Field label="About your shop" c={c}><TextInput value={details.description} onChangeText={v => setDetails(d => ({ ...d, description: v }))} multiline placeholder="What you sell, opening hours, how to find you…" placeholderTextColor={c.muted} style={[input, { minHeight: 110, paddingTop: 12, textAlignVertical: 'top' }]} /></Field>
          <PrimaryButton label="Save details" c={c} busy={busy === 'details'} onPress={() => run('details', () => shopsApi.update(shop.id, details), 'Shop updated')} />
          <Text style={{ color: c.muted, fontSize: 12, textAlign: 'center' }}>Highlights are edited on your shop page: tap View, then New under Highlights.</Text>
        </>}
      </ScrollView>

      {/* Add / edit product */}
      <Sheet visible={!!productForm} title={productForm?.id ? 'Edit product' : 'Add a product'} onClose={() => setProductForm(null)} c={c}>
        {!!productForm && <>
          <Pressable onPress={pickProductPhoto} accessibilityRole="button" accessibilityLabel="Product photo"
            style={{ alignSelf: 'center', width: 150, height: 150, borderRadius: 20, borderWidth: productForm.photo || productForm.imageUrl ? 0 : 1.5, borderStyle: 'dashed', borderColor: c.purple, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: c.card }}>
            {productForm.photo || productForm.imageUrl
              ? <Image source={{ uri: productForm.photo ? productForm.photo.uri : mediaUrl(productForm.imageUrl) }} style={{ width: '100%', height: '100%' }} />
              : <View style={{ alignItems: 'center', gap: 6 }}><Feather name="camera" size={26} color={c.purple} /><Text style={{ color: c.purple, fontWeight: '700', fontSize: 13 }}>Add photo</Text></View>}
          </Pressable>
          {(productForm.photo || productForm.imageUrl) && <Text style={{ color: c.purple, fontSize: 13, fontWeight: '700', textAlign: 'center' }} onPress={pickProductPhoto}>Change photo</Text>}
          <Field label="Name" c={c}><TextInput value={productForm.name} onChangeText={v => setProductForm(f => ({ ...f, name: v }))} placeholder="e.g. Hand-made candle" placeholderTextColor={c.muted} style={input} maxLength={120} /></Field>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Field label="Price (PLN)" c={c}><TextInput value={productForm.price} onChangeText={v => setProductForm(f => ({ ...f, price: v }))} placeholder="0.00" keyboardType="decimal-pad" placeholderTextColor={c.muted} style={input} /></Field></View>
            <View style={{ flex: 1 }}><Field label="In stock" c={c}><TextInput value={productForm.stock} onChangeText={v => setProductForm(f => ({ ...f, stock: v.replace(/\D/g, '') }))} placeholder="0" keyboardType="number-pad" placeholderTextColor={c.muted} style={input} /></Field></View>
          </View>
          <Field label="Delivery" c={c}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {DELIVERY.map(([k, l, icon]) => <Chip key={k} label={l} icon={icon} c={c} on={productForm.shippingMethod === k} onPress={() => setProductForm(f => ({ ...f, shippingMethod: k }))} />)}
            </View>
          </Field>
          {!['PICKUP', 'DIGITAL'].includes(productForm.shippingMethod) && <Field label="Delivery price (PLN)" c={c} hint="Leave empty for free delivery."><TextInput value={productForm.shippingPrice} onChangeText={v => setProductForm(f => ({ ...f, shippingPrice: v }))} placeholder="0.00" keyboardType="decimal-pad" placeholderTextColor={c.muted} style={input} /></Field>}
          <WriteDescriptionButton current={productForm.description} onWritten={text => setProductForm(f => ({ ...f, description: text }))}
            details={{ title: productForm.name, category: shop.category, price: productForm.price, currency: 'PLN', delivery: productForm.shippingMethod, city: shop.city }} />
          <Field label="Description (optional)" c={c}><TextInput value={productForm.description} onChangeText={v => setProductForm(f => ({ ...f, description: v }))} multiline placeholder="Size, material, what's included…" placeholderTextColor={c.muted} style={[input, { minHeight: 90, paddingTop: 12, textAlignVertical: 'top' }]} /></Field>
          <PrimaryButton label={productForm.id ? 'Save changes' : 'Add product'} c={c} busy={busy === 'product'} onPress={saveProduct} />
          {!!productForm.id && <PrimaryButton label="Delete product" danger c={c} busy={busy === 'del'} onPress={() => deleteProduct({ id: productForm.id, name: productForm.name })} />}
        </>}
      </Sheet>

      {/* Add service */}
      <Sheet visible={!!serviceForm} title="Add a service" onClose={() => setServiceForm(null)} c={c}>
        {!!serviceForm && <>
          <Field label="Service name" c={c}><TextInput value={serviceForm.name} onChangeText={v => setServiceForm(f => ({ ...f, name: v }))} placeholder="e.g. Skin fade" placeholderTextColor={c.muted} style={input} maxLength={80} /></Field>
          <Field label="How long it takes" c={c}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {DURATIONS.map(m => <Chip key={m} label={m < 60 ? `${m} min` : `${m / 60}${m % 60 ? '.5' : ''} h`} c={c} on={serviceForm.minutes === m} onPress={() => setServiceForm(f => ({ ...f, minutes: m }))} />)}
            </View>
          </Field>
          <Field label="Price (PLN)" c={c}><TextInput value={serviceForm.price} onChangeText={v => setServiceForm(f => ({ ...f, price: v }))} placeholder="0.00" keyboardType="decimal-pad" placeholderTextColor={c.muted} style={input} /></Field>
          <PrimaryButton label="Add service" c={c} busy={busy === 'service'} onPress={saveService} />
        </>}
      </Sheet>

      {/* Add times: pick a day, tap any number of times, save */}
      <Sheet visible={!!timesFor} title={timesFor ? `Times for ${timesFor.name}` : ''} onClose={() => setTimesFor(null)} c={c}>
        {!!timesFor && <>
          <Text style={{ color: c.muted, fontSize: 13 }}>Pick a day, then tap every time you can take a booking. Each lasts {timesFor.durationMinutes} min.</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {days.map((d, i) => {
              const on = i === day;
              const count = picked.filter(t => new Date(t).toDateString() === d.toDateString()).length;
              return <Pressable key={i} onPress={() => setDay(i)} style={{ width: 56, paddingVertical: 8, borderRadius: 14, alignItems: 'center', backgroundColor: on ? c.lime : c.card, borderWidth: 1, borderColor: on ? c.lime : c.line }}>
                <Text style={{ color: on ? c.onLime : c.muted, fontSize: 11, fontWeight: '700' }}>{i === 0 ? 'Today' : d.toLocaleDateString([], { weekday: 'short' })}</Text>
                <Text style={{ color: on ? c.onLime : c.text, fontSize: 17, fontWeight: '900' }}>{d.getDate()}</Text>
                <View style={{ height: 6, marginTop: 2 }}>{count > 0 && <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: on ? c.onLime : c.purple }} />}</View>
              </Pressable>;
            })}
          </ScrollView>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {TIMES.map(hm => {
              const t = at(day, hm).getTime();
              const past = t < soonest;
              const taken = existing.includes(t);
              const on = picked.includes(t);
              return <Pressable key={hm.join(':')} disabled={past || taken} onPress={() => toggleTime(t)} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: past || taken }}
                style={{ width: '23%', height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', opacity: past ? 0.3 : 1,
                  backgroundColor: on ? c.lime : taken ? c.purpleSoft : c.card, borderWidth: 1, borderColor: on ? c.lime : c.line }}>
                <Text style={{ color: on ? c.onLime : taken ? c.purple : c.text, fontWeight: '700', fontSize: 13 }}>{pad(hm[0])}:{pad(hm[1])}</Text>
              </Pressable>;
            })}
          </View>
          <Text style={{ color: c.muted, fontSize: 12 }}>Violet times are already open for booking.</Text>
          <PrimaryButton label={picked.length ? `Add ${picked.length} time${picked.length === 1 ? '' : 's'}` : 'Tap times to add them'} c={c} disabled={!picked.length} busy={busy === 'times'} onPress={saveTimes} />
        </>}
      </Sheet>
    </SafeAreaView>
  );
}
