import { useCallback, useEffect, useState } from 'react';
import { Megaphone, Trash2 } from 'lucide-react';
import { shopsApi, dispatchToast } from '../api/client';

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

const errorText = (e, fallback) => e?.response?.data?.message || e?.response?.data?.error || fallback;

/**
 * A shop's announcements. Customers see the latest update first, with earlier ones a click
 * away. The owner also gets a box to post one (their followers are told) and can delete any.
 * Renders nothing for a customer when the shop has posted nothing.
 */
export default function ShopAnnouncements({ shopId, isOwner = false }) {
  const [items, setItems] = useState(null);
  const [draft, setDraft] = useState('');
  const [posting, setPosting] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(() => {
    shopsApi.announcements(shopId).then((r) => setItems(Array.isArray(r.data) ? r.data : [])).catch(() => setItems([]));
  }, [shopId]);
  useEffect(() => { load(); }, [load]);

  const post = async (e) => {
    e.preventDefault();
    const message = draft.trim();
    if (!message || posting) return;
    setPosting(true);
    try {
      const { data } = await shopsApi.postAnnouncement(shopId, message);
      setItems((prev) => [data, ...(prev || [])]);
      setDraft('');
      dispatchToast('Posted. Your followers have been told.', 'success');
    } catch (err) {
      dispatchToast(errorText(err, 'Could not post the announcement.'), 'error');
    } finally { setPosting(false); }
  };

  const remove = async (item) => {
    if (!window.confirm('Delete this announcement? It disappears from your shop.')) return;
    try {
      await shopsApi.deleteAnnouncement(shopId, item.id);
      setItems((prev) => (prev || []).filter((a) => a.id !== item.id));
    } catch (err) { dispatchToast(errorText(err, 'Could not delete it.'), 'error'); }
  };

  if (items === null || (!isOwner && items.length === 0)) return null;
  const visible = showAll ? items : items.slice(0, isOwner ? 5 : 1);

  return (
    <section className="mb-8" aria-label="Shop announcements">
      <div className="flex items-center gap-3 mb-3">
        <h3 className="flex-1 text-lg font-bold text-white">{isOwner ? 'Announcements' : 'Latest from the shop'}</h3>
        {items.length > visible.length && (
          <button type="button" onClick={() => setShowAll(true)} className="text-sm font-semibold text-[#CDFF00] hover:underline">
            See all {items.length}
          </button>
        )}
      </div>

      {isOwner && (
        <form onSubmit={post} className="mb-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
          <label htmlFor="shop-announcement" className="sr-only">Announcement</label>
          <textarea
            id="shop-announcement"
            value={draft}
            onChange={(e) => setDraft(e.target.value.slice(0, MAX))}
            rows={3}
            placeholder="Back in stock on Friday, new opening hours, a weekend offer…"
            className="w-full resize-y bg-transparent text-[15px] leading-relaxed text-white placeholder:text-gray-500 focus:outline-none"
          />
          <div className="mt-2 flex items-center gap-3">
            <p className="flex-1 text-xs text-gray-400">Your followers get a notification. {draft.length}/{MAX}</p>
            <button type="submit" disabled={!draft.trim() || posting}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#CDFF00] text-black text-sm font-semibold disabled:opacity-50 hover:brightness-105">
              <Megaphone className="w-4 h-4" /> {posting ? 'Posting…' : 'Post'}
            </button>
          </div>
        </form>
      )}

      {isOwner && items.length === 0 && (
        <p className="text-sm text-gray-400">Nothing posted yet. Announcements show at the top of your shop.</p>
      )}

      <ul className="flex flex-col gap-2.5">
        {visible.map((item, i) => (
          <li key={item.id} className={`flex gap-3 rounded-2xl border p-4 ${i === 0 && !isOwner ? 'border-[#7D39EB]/40 bg-[#7D39EB]/10' : 'border-white/10 bg-white/[0.03]'}`}>
            <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#7D39EB]/20 text-[#C4A1FF]">
              <Megaphone className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="whitespace-pre-line break-words text-[15px] leading-relaxed text-white">{item.message}</p>
              <p className="mt-1 text-xs text-gray-400">{ago(item.createdAt)}</p>
            </div>
            {isOwner && (
              <button type="button" onClick={() => remove(item)} aria-label="Delete announcement" className="self-start p-1 text-gray-400 hover:text-red-300">
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
