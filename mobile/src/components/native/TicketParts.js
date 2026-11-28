import React from 'react';
import { View } from 'react-native';

/** "Tonight", "Tomorrow", "In 3 days", or nothing for far-off and past events. */
export const countdown = (iso, now) => {
  const t = Date.parse(iso);
  if (!Number.isFinite(t) || t < now) return null;
  const days = Math.floor((new Date(t).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86400000);
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days < 14 ? `In ${days} days` : null;
};
/** A notched tear line, like the perforation on a paper ticket. */
export function TearLine({ c }) {
  return (
    <View style={{ height: 22, justifyContent: 'center' }}>
      <View style={{ position: 'absolute', left: -11, width: 22, height: 22, borderRadius: 11, backgroundColor: c.bg }} />
      <View style={{ position: 'absolute', right: -11, width: 22, height: 22, borderRadius: 11, backgroundColor: c.bg }} />
      <View style={{ marginHorizontal: 16, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: c.line }} />
    </View>
  );
}

