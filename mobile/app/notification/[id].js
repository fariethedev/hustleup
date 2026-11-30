import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '../../src/components/native/Icon';
import { BackButton, usePalette } from '../../src/components/native/Kit';
import { notificationsApi } from '../../src/api/client';
import { typeOf, notificationTarget } from '../../src/utils/notificationRoutes';
import { guideFor } from '../../src/utils/notificationGuide';

/**
 * One notification, explained: the full message, what it means, what to do next and a
 * button to the thing it is about. Tapping a notification in the list opens this screen.
 */
export default function NotificationDetail() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const c = usePalette();
  const [n, setN] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    notificationsApi.get(id)
      .then(r => r.data)
      // Older servers have no single-notification endpoint; fall back to the list.
      .catch(() => notificationsApi.getAll().then(r => (Array.isArray(r.data) ? r.data : r.data?.content || []).find(x => String(x.id) === String(id))))
      .then(found => {
        if (cancelled) return;
        if (!found) { setError('This notification no longer exists.'); return; }
        setN(found);
        if (!found.read && !found.isRead) notificationsApi.markRead(found.id).catch(() => {});
      })
      .catch(() => { if (!cancelled) setError('Could not load this notification.'); });
    return () => { cancelled = true; };
  }, [id]);

  const t = typeOf(n);
  const guide = guideFor(n);
  const target = n ? notificationTarget(n) : null;
  const when = n?.createdAt ? new Date(n.createdAt).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={['top']}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10 }}>
        <BackButton fallback="/notifications" />
        <Text style={{ color: c.text, fontSize: 18, fontWeight: '800' }}>Notification</Text>
      </View>

      {error ? (
        <View style={{ alignItems: 'center', gap: 12, padding: 32 }}>
          <Feather name="bell" size={30} color={c.muted} />
          <Text style={{ color: c.text, fontSize: 16, textAlign: 'center' }}>{error}</Text>
        </View>
      ) : !n ? <ActivityIndicator color={c.purple} style={{ marginTop: 40 }} /> : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60, gap: 16 }}>
          <View style={{ gap: 14, padding: 20, borderRadius: 22, backgroundColor: c.card, borderWidth: 1, borderColor: c.line }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: `${t.color}22` }}>
                <Feather name={t.icon} size={22} color={t.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.purple, fontSize: 12, fontWeight: '800', letterSpacing: 0.6 }}>{guide.label.toUpperCase()}</Text>
                {!!when && <Text style={{ color: c.muted, fontSize: 13, marginTop: 2 }}>{when}</Text>}
              </View>
            </View>
            <Text style={{ color: c.text, fontSize: 22, fontWeight: '800', lineHeight: 28 }}>{n.title || guide.label}</Text>
            {!!n.message && <Text selectable style={{ color: c.text, fontSize: 16, lineHeight: 24 }}>{n.message}</Text>}
          </View>

          <View style={{ gap: 8, padding: 18, borderRadius: 20, backgroundColor: c.card, borderWidth: 1, borderColor: c.line }}>
            <Text style={{ color: c.text, fontSize: 15, fontWeight: '800' }}>What this means</Text>
            <Text style={{ color: c.muted, fontSize: 15, lineHeight: 22 }}>{guide.about}</Text>
            {guide.next.length > 0 && <>
              <Text style={{ color: c.text, fontSize: 15, fontWeight: '800', marginTop: 8 }}>What to do next</Text>
              {guide.next.map(step => <View key={step} style={{ flexDirection: 'row', gap: 8 }}>
                <Text style={{ color: c.purple, fontSize: 15, lineHeight: 22 }}>•</Text>
                <Text style={{ flex: 1, color: c.muted, fontSize: 15, lineHeight: 22 }}>{step}</Text>
              </View>)}
            </>}
          </View>

          {!!target && !!guide.action && (
            <Pressable accessibilityRole="button" onPress={() => router.push(target)}
              style={({ pressed }) => ({ minHeight: 52, borderRadius: 26, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: c.lime, opacity: pressed ? 0.85 : 1 })}>
              <Text style={{ color: c.onLime || '#151A00', fontSize: 16, fontWeight: '800' }}>{guide.action}</Text>
              <Feather name="arrow-right" size={18} color={c.onLime || '#151A00'} />
            </Pressable>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
