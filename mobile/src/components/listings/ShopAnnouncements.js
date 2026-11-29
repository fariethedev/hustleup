import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, TextInput, View } from 'react-native';
import { Feather } from '../native/Icon';
import { usePalette } from '../native/Kit';
import { shopsApi } from '../../api/client';
import { errorMessage } from '../../utils/marketplace';

const MAX = 500;

function ago(iso) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} d ago`;
  return new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' });
}

/**
 * A shop's announcements. Customers see the latest update at the top of the shop, with
 * earlier ones a tap away. The owner also gets a box to post one (their followers are told)
 * and can delete any. Renders nothing for a customer when the shop has posted nothing.
 */
export default function ShopAnnouncements({ shopId, owner = false }) {
  const c = usePalette();
  const [items, setItems] = useState(null);
  const [draft, setDraft] = useState('');
  const [posting, setPosting] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(() => {
    shopsApi.announcements(shopId).then(r => setItems(Array.isArray(r.data) ? r.data : [])).catch(() => setItems([]));
  }, [shopId]);
  useEffect(() => { load(); }, [load]);

  const post = async () => {
    const message = draft.trim();
    if (!message || posting) return;
    setPosting(true);
    try {
      const { data } = await shopsApi.postAnnouncement(shopId, message);
      setItems(prev => [data, ...(prev || [])]);
      setDraft('');
      Alert.alert('Posted', 'Your followers have been told.');
    } catch (e) { Alert.alert('Could not post', errorMessage(e)); }
    finally { setPosting(false); }
  };

  const remove = item => Alert.alert('Delete this announcement?', 'It disappears from your shop. Followers who were notified keep the notification.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => {
      try { await shopsApi.deleteAnnouncement(shopId, item.id); setItems(prev => (prev || []).filter(a => a.id !== item.id)); }
      catch (e) { Alert.alert('Could not delete', errorMessage(e)); }
    } },
  ]);

  if (items === null) return owner ? <ActivityIndicator color={c.purple} style={{ padding: 16 }} /> : null;
  if (!owner && !items.length) return null;

  const visible = showAll ? items : items.slice(0, owner ? 5 : 1);

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ flex: 1, color: c.text, fontSize: 17, fontWeight: '800' }}>{owner ? 'Announcements' : 'Latest from the shop'}</Text>
        {items.length > visible.length && <Pressable onPress={() => setShowAll(true)} hitSlop={8} accessibilityRole="button">
          <Text style={{ color: c.purple, fontSize: 14, fontWeight: '700' }}>See all {items.length}</Text>
        </Pressable>}
      </View>

      {owner && <View style={{ padding: 14, borderRadius: 18, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, gap: 10 }}>
        <TextInput value={draft} onChangeText={t => setDraft(t.slice(0, MAX))} multiline placeholder="Back in stock on Friday, new opening hours, a weekend offer…"
          placeholderTextColor={c.muted} accessibilityLabel="Announcement"
          style={{ minHeight: 76, color: c.text, fontSize: 15, lineHeight: 21, textAlignVertical: 'top', padding: 0 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={{ flex: 1, color: c.muted, fontSize: 12 }}>Your followers get a notification. {draft.length}/{MAX}</Text>
          <Pressable onPress={post} disabled={!draft.trim() || posting} accessibilityRole="button" accessibilityLabel="Post announcement"
            style={({ pressed }) => ({ height: 40, paddingHorizontal: 18, borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.lime, opacity: !draft.trim() || posting ? 0.5 : pressed ? 0.85 : 1 })}>
            {posting ? <ActivityIndicator color={c.onLime} size="small" /> : <Feather name="megaphone" size={15} color={c.onLime} />}
            <Text style={{ color: c.onLime, fontWeight: '800', fontSize: 14 }}>Post</Text>
          </Pressable>
        </View>
      </View>}

      {owner && !items.length && <Text style={{ color: c.muted, fontSize: 13 }}>Nothing posted yet. Announcements show at the top of your shop.</Text>}

      {visible.map((item, i) => (
        <View key={item.id} style={{ flexDirection: 'row', gap: 12, padding: 14, borderRadius: 18, backgroundColor: i === 0 && !owner ? c.purpleSoft : c.card, borderWidth: 1, borderColor: i === 0 && !owner ? c.purpleSoft : c.line }}>
          <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: i === 0 && !owner ? c.card : c.purpleSoft }}>
            <Feather name="megaphone" size={16} color={c.purple} />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ color: c.text, fontSize: 15, lineHeight: 21 }}>{item.message}</Text>
            <Text style={{ color: c.muted, fontSize: 12 }}>{ago(item.createdAt)}</Text>
          </View>
          {owner && <Pressable onPress={() => remove(item)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Delete announcement" style={{ paddingTop: 2 }}>
            <Feather name="trash-2" size={17} color={c.muted} />
          </Pressable>}
        </View>
      ))}
    </View>
  );
}
