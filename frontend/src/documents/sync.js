/** Authenticated, ordered, idempotent update transport. No credentials enter the editor frame. */
export function documentSync({ api, bookingId, onUpdates, onState }) {
  const pending = [];
  let cursor = 0, stopped = false, started = false, timer;
  const path = `/bookings/${encodeURIComponent(bookingId)}/document/updates`;
  const tick = async () => {
    if (stopped) return;
    let delay = 1000;
    try {
      // Upload only the updates present at the start; new typing cannot starve reads.
      const batch = [];
      let size = 0;
      for (const update of pending.slice(0, 64)) {
        if (size + update.data.length > 1500000) break;
        batch.push(update); size += update.data.length;
      }
      if (batch.length) {
        await api.post(path, { updates: batch });
        pending.splice(0, batch.length);
      }
      const { data } = await api.get(path, { params: { after: cursor } });
      if (stopped) return;
      if (data.length) { onUpdates(data); cursor = data[data.length - 1].sequence; }
      if (data.length === 200) delay = 0;
      onState(pending.length ? 'Saving changes…' : 'Live · All changes saved', pending.length > 0);
    } catch (error) {
      if (!stopped) onState([400, 403, 404, 413].includes(error.response?.status) ? 'Cannot sync this workspace. Download your unsaved copy. ' + (error.response?.data?.message || '') : 'Connection interrupted. Keep this page open while we reconnect.', pending.length > 0);
      delay = 3000;
    }
    if (!stopped) timer = setTimeout(tick, delay);
  };
  return {
    enqueue(update) { pending.push(update); onState('Saving changes…', true); },
    start() { if (!started) { started = true; tick(); } },
    stop() { stopped = true; clearTimeout(timer); },
  };
}
