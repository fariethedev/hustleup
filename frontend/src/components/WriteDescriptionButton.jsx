import { useState } from 'react';
import { Sparkles, Loader } from 'lucide-react';
import { aiApi, dispatchToast } from '../api/client';

/**
 * "Write it for me": drafts a description from what the seller has filled in. Anything they
 * already wrote is used as their notes and polished. The draft goes into the box to edit;
 * nothing is saved until the listing is.
 */
export default function WriteDescriptionButton({ details, current = '', onWritten, disabled }) {
  const [busy, setBusy] = useState(false);
  const write = async () => {
    if (busy) return;
    if (!String(details?.title || '').trim()) { dispatchToast('Add a title first, so there is something to describe.', 'error'); return; }
    setBusy(true);
    try {
      const language = document.documentElement.lang || navigator.language || 'en';
      const { data } = await aiApi.describe({ ...details, notes: [details?.notes, current].filter(Boolean).join(' ').slice(0, 400), language });
      if (data?.description) onWritten(data.description);
    } catch (e) {
      dispatchToast(e.response?.data?.error || 'Could not write a description right now. Please try again.', 'error');
    } finally { setBusy(false); }
  };
  return (
    <button type="button" onClick={write} disabled={busy || disabled} aria-busy={busy}
      className="inline-flex min-h-10 items-center gap-2 rounded-full bg-violet-500/15 px-4 text-sm font-semibold text-violet-300 hover:bg-violet-500/25 disabled:opacity-60">
      {busy ? <Loader className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
      {busy ? 'Writing…' : current ? 'Rewrite it for me' : 'Write it for me'}
    </button>
  );
}
