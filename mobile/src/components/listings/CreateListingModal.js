import React, { useRef, useState } from 'react';
import { CropHost } from '../native/ImageCropper';
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '../native/Icon';
import { useRouter } from 'expo-router';
import { authApi, feedApi, listingsApi } from '../../api/client';
import ListingTypeFields, { TYPE_COPY, defaultExtra, toSubmission, validateExtra } from './ListingTypeFields';
import { LISTING_CATEGORIES, categoryLabel, errorMessage, needsPayouts } from '../../utils/marketplace';
import { promptPayouts } from '../../utils/payoutsPrompt';
import { pickCroppedPhotos, uploadAsset } from '../../utils/media';
import WriteDescriptionButton from './WriteDescriptionButton';

import { fonts, usePalette } from '../native/Kit';

const SELLER_CURRENCIES = ['PLN', 'EUR', 'USD', 'GBP', 'ZAR', 'CAD', 'AUD', 'CHF', 'SEK', 'NOK', 'DKK', 'CZK', 'HUF', 'JPY'];
const blank = { title: '', description: '', price: '', currency: 'PLN', city: '', listingType: '', negotiable: false, swapEnabled: false, agentFee: false, agentFeeAmount: '' };

export default function CreateListingModal({ visible, onClose, onCreated }) {
  const colors = usePalette();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(0);
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const scroll = useRef(null);
  const move = value => { setStep(value); scroll.current?.scrollTo({ y: 0, animated: false }); };
  const [draft, setDraft] = useState(blank);
  const [images, setImages] = useState([]);
  const [extra, setExtra] = useState({});
  const [shareToFeed, setShareToFeed] = useState(true);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const submitting = useRef(false);
  const field = (name, value) => setDraft(old => ({ ...old, [name]: value }));
  const close = () => {
    if (submitting.current || picking) return;
    if (draft.title || draft.description || draft.price || draft.city || draft.listingType || images.length) {
      Alert.alert('Discard listing?', 'Your draft has not been published.', [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: () => { setDraft(blank); setImages([]); setExtra({}); setStep(0); onClose(); } },
      ]);
    } else onClose();
  };
  const pick = async () => {
    if (picking || busy) return;
    setPicking(true);
    try {
      const picked = await pickCroppedPhotos([1, 1], 6 - images.length);
      if (picked.length) setImages(old => [...old, ...picked].slice(0, 6));
    } catch (error) { Alert.alert('Could not add photo', error.message); }
    finally { setPicking(false); }
  };
  const submit = async () => {
    if (submitting.current || picking) return;
    if (!draft.listingType) return Alert.alert('Choose a category', 'Select the category that best describes your listing.');
    if (!draft.title.trim()) return Alert.alert('Add a title', 'Give your listing a short, clear title.');
    const tailored = validateExtra(draft.listingType, extra);
    if (step >= 1 && tailored) return Alert.alert('A few more details', tailored);
    const submission = toSubmission(draft.listingType, extra);
    const price = submission.price ?? draft.price.trim().replace(',', '.');
    if (step >= 1 && !/^\d+(\.\d{1,2})?$/.test(price)) return Alert.alert('Check the price', `Enter a price in ${draft.currency}, with up to two decimal places. Use 0 for free.`);
    if (!Number.isFinite(Number(price))) return Alert.alert('Check the price', 'Enter a valid amount.');
    const agentFeeAmount = draft.agentFeeAmount.trim().replace(',', '.');
    if (draft.listingType === 'RENTAL' && draft.agentFee && (!/^\d+(\.\d{1,2})?$/.test(agentFeeAmount) || !Number.isFinite(Number(agentFeeAmount)))) return Alert.alert('Check the agent fee', `Enter the agent fee in ${draft.currency}, with up to two decimal places.`);
    if (step < 2) { move(2); return; }
    submitting.current = true;
    setBusy(true);
    try {
      const form = new FormData();
      form.append('title', draft.title.trim());
      form.append('description', draft.description.trim());
      form.append('listingType', draft.listingType);
      form.append('price', price);
      form.append('currency', draft.currency);
      form.append('city', draft.city.trim());
      form.append('negotiable', String(draft.negotiable));
      form.append('swapEnabled', String(!!draft.swapEnabled));
      if (draft.listingType === 'RENTAL') form.append('agentFeeAmount', draft.agentFee ? agentFeeAmount : '0');
      Object.entries(submission.fields).forEach(([key, value]) => form.append(key, String(value)));
      if (Object.keys(submission.meta).length) form.append('meta', JSON.stringify(submission.meta));
      images.forEach(image => form.append('images', uploadAsset(image)));
      const { data } = await listingsApi.create(form);
      if (shareToFeed && data?.id) {
        // Announce it on the feed with the listing attached; a failure here must not undo the listing.
        const post = new FormData();
        post.append('content', `🆕 ${draft.title.trim()} — ${Number(price) === 0 ? 'Free' : `${price} ${draft.currency}`}${draft.city ? ` · ${draft.city.trim()}` : ''}`);
        post.append('linkedListingId', data.id);
        if (images[0]) post.append('media', uploadAsset(images[0]));
        await feedApi.createPost(post).catch(() => Alert.alert('Listing published', 'It could not be shared to the feed — you can post it from your profile.'));
      }
      setDraft(blank); setImages([]); setExtra({}); setStep(0); onClose(); onCreated?.(data);
    } catch (error) {
      const body = error?.response?.data;
      if (body?.emailVerificationRequired) {
        // Selling needs a verified email. Send a fresh code and take them straight to the
        // code screen instead of a dead-end error; the draft stays in the editor.
        Alert.alert('Verify your email first', `We need to confirm ${body.email || 'your email'} before you can publish. Your draft is saved.`, [
          { text: 'Later', style: 'cancel' },
          { text: 'Verify now', onPress: () => { authApi.resendCode(body.email).catch(() => {}); onClose(); router.push({ pathname: '/verify-code', params: { email: body.email } }); } },
        ]);
      } else if (needsPayouts(error)) promptPayouts(router, onClose);
      else Alert.alert('Could not publish', errorMessage(error, 'Your draft is still here. Please try again.'));
    }
    finally { submitting.current = false; setBusy(false); }
  };

  const c = colors;
  const STEPS = ['Category', 'Details', 'Photos'];
  const input = { minHeight: 54, borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, paddingHorizontal: 16, paddingVertical: 14, color: c.text, fontFamily: fonts.body, fontSize: 16 };
  const fieldLabel = { color: c.text, fontFamily: fonts.medium, fontSize: 13 };
  const section = text => <Text style={{ color: c.text, fontFamily: fonts.heading, fontSize: 18, marginTop: 8 }}>{text}</Text>;
  const label = text => <Text style={fieldLabel}>{text}</Text>;
  const switchRow = (title, subtitle, value, onChange) => (
    <Pressable onPress={() => onChange(!value)} disabled={busy} accessibilityRole="switch" accessibilityState={{ checked: value }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 6 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.text, fontFamily: fonts.medium, fontSize: 15 }}>{title}</Text>
        {!!subtitle && <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13, lineHeight: 18 }}>{subtitle}</Text>}
      </View>
      <Switch value={value} onValueChange={onChange} disabled={busy} trackColor={{ true: c.purple, false: c.line }} thumbColor="#FFFFFF" />
    </Pressable>
  );
  const card = children => <View style={{ borderRadius: 20, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, paddingHorizontal: 16, paddingVertical: 6 }}>{children}</View>;
  const divider = <View style={{ height: 1, backgroundColor: c.line }} />;
  const next = () => {
    if (step === 0) {
      if (!draft.listingType) { Alert.alert('Choose a category', 'Select what you are offering to continue.'); return; }
      move(1);
    } else submit();
  };
  const currencyButton = (
    <Pressable accessibilityRole="button" accessibilityLabel={`Currency, ${draft.currency}`} accessibilityState={{ expanded: currencyOpen }} onPress={() => setCurrencyOpen(open => !open)} disabled={busy}
      style={{ minHeight: 54, minWidth: 96, paddingHorizontal: 14, borderRadius: 16, borderWidth: currencyOpen ? 2 : 1, borderColor: currencyOpen ? c.accent : c.line, backgroundColor: c.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
      <Text style={{ color: c.text, fontFamily: fonts.medium, fontSize: 16 }}>{draft.currency}</Text>
      <Feather name={currencyOpen ? 'chevron-up' : 'chevron-down'} size={18} color={c.muted} />
    </Pressable>
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close}>
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <View style={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48 }}>
            <TouchableOpacity onPress={close} disabled={busy || picking} accessibilityLabel="Close listing editor" style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: c.soft }}>
              <Feather name="x" size={20} color={c.text} />
            </TouchableOpacity>
            <Text style={{ flex: 1, textAlign: 'center', color: c.text, fontFamily: fonts.heading, fontSize: 17 }}>New listing</Text>
            <View style={{ width: 44 }} />
          </View>
          <View style={{ gap: 6 }} accessible accessibilityLabel={`Step ${step + 1} of 3, ${STEPS[step]}`}>
            <View style={{ flexDirection: 'row', gap: 6 }}>{STEPS.map((_, i) => <View key={i} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: i <= step ? c.accent : c.line }} />)}</View>
            <Text style={{ color: c.muted, fontFamily: fonts.medium, fontSize: 13 }}>Step {step + 1} of 3 · {STEPS[step]}</Text>
          </View>
        </View>

        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView ref={scroll} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32, gap: 16 }} keyboardShouldPersistTaps="handled">
            {step === 0 && <>
              <View style={{ gap: 4, marginBottom: 4 }}>
                <Text style={{ color: c.text, fontFamily: fonts.heading, fontSize: 26, letterSpacing: -0.4 }}>What are you offering?</Text>
                <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 15 }}>Pick the closest fit. You describe it in the next step.</Text>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                {LISTING_CATEGORIES.map(category => {
                  const on = draft.listingType === category.key;
                  return <Pressable key={category.key} disabled={busy} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={category.label}
                    onPress={() => { if (draft.listingType !== category.key) setExtra(defaultExtra(category.key)); field('listingType', category.key); }}
                    style={({ pressed }) => ({ width: '47.8%', minHeight: 104, padding: 14, borderRadius: 20, borderWidth: on ? 2 : 1, borderColor: on ? c.purple : c.line, backgroundColor: on ? c.purpleSoft : c.card, justifyContent: 'space-between', opacity: pressed ? 0.85 : 1 })}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.purple : c.soft }}>
                        <Feather name={category.icon} size={19} color={on ? '#FFFFFF' : c.text} />
                      </View>
                      {on && <Feather name="check-circle" size={20} color={c.purple} />}
                    </View>
                    <Text style={{ color: c.text, fontFamily: fonts.medium, fontSize: 15 }} numberOfLines={2}>{category.label}</Text>
                  </Pressable>;
                })}
              </View>
            </>}

            {step === 1 && <>
              {section('The basics')}
              <View style={{ gap: 8 }}>
                {label(String(TYPE_COPY[draft.listingType]?.title || 'Title').replace(/\s*\*$/, ''))}
                <TextInput accessibilityLabel="Listing title" style={input} value={draft.title} onChangeText={value => field('title', value)} placeholder={TYPE_COPY[draft.listingType]?.titleHint || 'What are you offering?'} placeholderTextColor={c.muted} maxLength={120} editable={!busy} />
              </View>
              {draft.listingType !== 'EVENT' ? <View style={{ gap: 8 }}>
                {label(TYPE_COPY[draft.listingType]?.price || 'Price')}
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TextInput accessibilityLabel={`Price in ${draft.currency}`} style={[input, { flex: 1 }]} value={draft.price} onChangeText={value => field('price', value)} placeholder={TYPE_COPY[draft.listingType]?.priceHint || '0.00'} placeholderTextColor={c.muted} keyboardType="decimal-pad" editable={!busy} />
                  {currencyButton}
                </View>
              </View> : <View style={{ gap: 8 }}>{label('Currency')}<View style={{ flexDirection: 'row' }}>{currencyButton}</View></View>}
              {currencyOpen && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {SELLER_CURRENCIES.map(code => {
                  const on = draft.currency === code;
                  return <Pressable key={code} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => { field('currency', code); setCurrencyOpen(false); }}
                    style={{ minHeight: 40, minWidth: 64, paddingHorizontal: 12, borderRadius: 20, borderWidth: 1, borderColor: on ? c.purple : c.line, backgroundColor: on ? c.purple : c.card, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: on ? '#FFFFFF' : c.text, fontFamily: fonts.medium, fontSize: 14 }}>{code}</Text>
                  </Pressable>;
                })}
              </View>}

              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 8 }}>
                <Text style={{ color: c.text, fontFamily: fonts.heading, fontSize: 18 }}>Description</Text>
                <WriteDescriptionButton disabled={busy} current={draft.description} onWritten={text => field('description', text)}
                  details={{ title: draft.title, category: categoryLabel(draft.listingType), price: draft.price, currency: draft.currency, city: draft.city }} />
              </View>
              <TextInput accessibilityLabel="Description" style={[input, { minHeight: 120, textAlignVertical: 'top' }]} value={draft.description} onChangeText={value => field('description', value)} multiline placeholder="Condition, details, or what is included" placeholderTextColor={c.muted} editable={!busy} />

              <ListingTypeFields type={draft.listingType} extra={extra} setExtra={setExtra} inputStyle={input} fieldLabelStyle={fieldLabel} colors={c} currency={draft.currency} />

              {section('Where')}
              <View style={{ gap: 8 }}>
                {label(draft.listingType === 'LUGGAGE' ? 'Departing from' : 'City (optional)')}
                <TextInput accessibilityLabel="City" style={input} value={draft.city} onChangeText={value => field('city', value)} placeholder="e.g. Warsaw or Remote" placeholderTextColor={c.muted} editable={!busy} />
              </View>

              {section('Options')}
              {card(<>
                {switchRow('Open to offers', 'Buyers can suggest a price. You accept, counter or decline.', draft.negotiable, v => field('negotiable', v))}
                {['GOODS', 'FASHION', 'SKILL', 'HAIR_BEAUTY'].includes(draft.listingType) && <>{divider}{switchRow('Open to swaps', 'Let people offer an item (plus a cash top-up) instead of paying in full.', !!draft.swapEnabled, v => field('swapEnabled', v))}</>}
                {draft.listingType === 'RENTAL' && <>{divider}{switchRow('Agent fee applies', 'Shown to renters up front, next to the rent.', draft.agentFee, v => field('agentFee', v))}</>}
              </>)}
              {draft.listingType === 'RENTAL' && draft.agentFee && <View style={{ gap: 8 }}>
                {label(`Agent fee in ${draft.currency}`)}
                <TextInput accessibilityLabel={`Agent fee in ${draft.currency}`} style={input} value={draft.agentFeeAmount} onChangeText={value => field('agentFeeAmount', value)} keyboardType="decimal-pad" placeholder="0.00" placeholderTextColor={c.muted} editable={!busy} />
              </View>}
            </>}

            {step === 2 && <>
              <View style={{ gap: 4 }}>
                <Text style={{ color: c.text, fontFamily: fonts.heading, fontSize: 24, letterSpacing: -0.3 }}>{TYPE_COPY[draft.listingType]?.photos || 'Add photos'}</Text>
                <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 14, lineHeight: 20 }}>Up to 6. Choose several at once and crop each one. The first is the cover. {images.length}/6</Text>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {images.map((image, index) => <View key={`${image.uri}:${index}`} style={{ width: '31.5%', aspectRatio: 1, borderRadius: 16, overflow: 'hidden', backgroundColor: c.soft }}>
                  <Image source={{ uri: image.uri }} style={{ width: '100%', height: '100%' }} />
                  {index === 0 && <View style={{ position: 'absolute', left: 6, bottom: 6, paddingHorizontal: 8, height: 22, borderRadius: 11, backgroundColor: c.lime, justifyContent: 'center' }}><Text style={{ color: c.onLime, fontSize: 11, fontFamily: fonts.medium }}>Cover</Text></View>}
                  <TouchableOpacity disabled={busy} onPress={() => setImages(old => old.filter((_, i) => i !== index))} accessibilityLabel={`Remove photo ${index + 1}`}
                    style={{ position: 'absolute', right: 4, top: 4, width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' }}>
                    <Feather name="x" size={16} color="#FFF" />
                  </TouchableOpacity>
                </View>)}
                {images.length < 6 && <Pressable onPress={pick} disabled={busy || picking} accessibilityRole="button" accessibilityLabel="Choose photos"
                  style={({ pressed }) => ({ width: '31.5%', aspectRatio: 1, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.purple, backgroundColor: c.purpleSoft, alignItems: 'center', justifyContent: 'center', gap: 6, opacity: pressed ? 0.8 : 1 })}>
                  {picking ? <ActivityIndicator color={c.purple} /> : <><Feather name="image-plus" size={24} color={c.purple} /><Text style={{ color: c.purple, fontFamily: fonts.medium, fontSize: 13 }}>{images.length ? 'Add more' : 'Add photos'}</Text></>}
                </Pressable>}
              </View>

              {section('Preview')}
              <View style={{ flexDirection: 'row', gap: 12, padding: 12, borderRadius: 20, borderWidth: 1, borderColor: c.line, backgroundColor: c.card }}>
                <View style={{ width: 84, height: 105, borderRadius: 14, overflow: 'hidden', backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' }}>
                  {images[0] ? <Image source={{ uri: images[0].uri }} style={{ width: '100%', height: '100%' }} /> : <Feather name="image" size={22} color={c.muted} />}
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{[categoryLabel(draft.listingType), draft.city.trim()].filter(Boolean).join(' · ')}</Text>
                  <Text style={{ color: c.text, fontFamily: fonts.medium, fontSize: 15 }} numberOfLines={2}>{draft.title || 'Untitled'}</Text>
                  {draft.listingType !== 'EVENT' && !!draft.price && <View style={{ alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, backgroundColor: c.lime }}><Text style={{ color: c.onLime, fontFamily: fonts.heading, fontSize: 15 }}>{Number(draft.price.replace(',', '.')) === 0 ? 'Free' : `${draft.price} ${draft.currency}`}</Text></View>}
                  {!!draft.description && <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }} numberOfLines={2}>{draft.description}</Text>}
                </View>
              </View>
              {card(switchRow('Also share to the feed', 'Posts your listing with its first photo so followers see it.', shareToFeed, setShareToFeed))}
            </>}
          </ScrollView>

          <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderColor: c.line, backgroundColor: c.bg }}>
            {step > 0 && <Pressable accessibilityRole="button" disabled={busy || picking} onPress={() => move(step - 1)}
              style={({ pressed }) => ({ minHeight: 54, paddingHorizontal: 22, borderRadius: 27, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}>
              <Text style={{ color: c.text, fontFamily: fonts.medium, fontSize: 16 }}>Back</Text>
            </Pressable>}
            <Pressable accessibilityRole="button" accessibilityState={{ busy, disabled: busy || picking }} disabled={busy || picking} onPress={next}
              style={({ pressed }) => ({ flex: 1, minHeight: 54, borderRadius: 27, backgroundColor: c.lime, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: busy || picking ? 0.6 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] })}>
              {busy ? <ActivityIndicator color={c.onLime} /> : <>
                <Text style={{ color: c.onLime, fontFamily: fonts.heading, fontSize: 16 }}>{step === 2 ? 'Publish listing' : 'Continue'}</Text>
                <Feather name={step === 2 ? 'check' : 'arrow-right'} size={18} color={c.onLime} />
              </>}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </View>
    <CropHost /></Modal>
  );
}
