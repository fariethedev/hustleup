import React, { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text } from 'react-native';
import { Feather } from '../native/Icon';
import { usePalette } from '../native/Kit';
import { aiApi } from '../../api/client';
import { errorMessage } from '../../utils/marketplace';

const deviceLanguage = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().locale || 'en'; } catch { return 'en'; }
};

/**
 * "Write it for me": drafts a description from what the seller has already filled in. If
 * they already wrote something, that is used as their notes and polished. The draft lands in
 * the box to edit; nothing is saved until they save the listing.
 */
export default function WriteDescriptionButton({ details, current = '', onWritten, disabled }) {
  const c = usePalette();
  const [busy, setBusy] = useState(false);
  const write = async () => {
    if (busy) return;
    if (!String(details?.title || '').trim()) { Alert.alert('Add a title first', 'The writer needs at least a title to work from.'); return; }
    setBusy(true);
    try {
      const { data } = await aiApi.describe({ ...details, notes: [details?.notes, current].filter(Boolean).join(' ').slice(0, 400), language: deviceLanguage() });
      if (data?.description) onWritten(data.description);
    } catch (e) {
      Alert.alert('Could not write it', errorMessage(e, 'Please try again in a moment.'));
    } finally { setBusy(false); }
  };
  return (
    <Pressable onPress={write} disabled={busy || disabled} accessibilityRole="button" accessibilityState={{ busy, disabled: !!disabled }}
      accessibilityLabel={current ? 'Rewrite the description for me' : 'Write the description for me'}
      style={({ pressed }) => ({ alignSelf: 'flex-start', minHeight: 40, paddingHorizontal: 14, borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: c.purpleSoft, opacity: pressed || disabled ? 0.7 : 1 })}>
      {busy ? <ActivityIndicator size="small" color={c.purple} /> : <Feather name="sparkles" size={16} color={c.purple} />}
      <Text style={{ color: c.purple, fontWeight: '700', fontSize: 14 }}>{busy ? 'Writing…' : current ? 'Rewrite it for me' : 'Write it for me'}</Text>
    </Pressable>
  );
}
