import { useSearchParams } from 'react-router-dom';
import api from '../api/client';
import { documentSync } from '../documents/sync';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext';
import editorHtml from '../documents/editorHtml.generated';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const mime = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };

export default function Documents() {
  const [params] = useSearchParams();
  const bookingId = params.get('bookingId');
  return <DocumentEditor key={bookingId || 'local'} bookingId={bookingId} />;
}

function DocumentEditor({ bookingId }) {
  const { resolved } = useTheme();
  const sync = useRef(null);
  const actor = useRef(null);
  const [syncStatus, setSyncStatus] = useState('Connecting…');
  const [originalUrl, setOriginalUrl] = useState(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const frame = useRef(null);
  const picker = useRef(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');

  const send = useCallback((command, data = {}) => {
    frame.current?.contentWindow?.postMessage({ channel: 'hustleup-documents', command, ...data }, '*');
  }, []);

  useEffect(() => {
    if (!ready || !bookingId) return undefined;
    let cancelled = false;
    const session = documentSync({ api, bookingId,
      onUpdates: updates => send('updates', { updates }),
      onState: (status, pending) => { setSyncStatus(status); setDirty(pending); },
    });
    sync.current = session;
    api.get(`/bookings/${encodeURIComponent(bookingId)}/document`).then(({ data }) => {
      if (cancelled) return;
      actor.current = data.actorId; setOriginalUrl(data.url);
      send('open', { document: { name: data.name, base64: data.base64, kind: /\.pdf$/i.test(data.name) ? 'pdf' : 'docx' } });
    }).catch(() => { if (!cancelled) setError('Could not open this purchased document. Check payment and your access.'); });
    return () => { cancelled = true; session.stop(); sync.current = null; };
  }, [ready, bookingId, send]);

  useEffect(() => {
    const handleMessage = event => {
      if (event.source !== frame.current?.contentWindow || event.data?.channel !== 'hustleup-documents') return;
      const message = event.data.payload;
      if (!message || typeof message !== 'object') return;
      if (message.type === 'collaboration-update') { sync.current?.enqueue({ updateId: message.updateId, data: message.data }); return; }
      if (message.type === 'collaboration-ready') { sync.current?.start(); return; }
      if (message.type === 'ready') setReady(true);
      else if (message.type === 'busy') setBusy(!!message.value);
      else if (message.type === 'dirty' && !bookingId) setDirty(true);
      else if (message.type === 'opened') { setOpened({ name: message.name, kind: message.kind }); setDirty(false); if (bookingId && actor.current) send('collaborate', { actorId: actor.current }); }
      else if (message.type === 'export' && opened && message.kind === opened.kind && typeof message.base64 === 'string') {
        if (message.base64.length > 30 * 1024 * 1024 || !/^[A-Za-z0-9+/]*={0,2}$/.test(message.base64)) {
          setError('The edited file is too large to export.'); return;
        }
        try {
          const bytes = Uint8Array.from(atob(message.base64), char => char.charCodeAt(0));
          const url = URL.createObjectURL(new Blob([bytes], { type: mime[message.kind] }));
          const link = document.createElement('a');
          const stem = opened.name.replace(/\.(pdf|docx)$/i, '').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80) || 'document';
          link.href = url; link.download = `${stem}-edited.${message.kind}`; link.click();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
        } catch { setError('Could not download the edited copy.'); }
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [opened, bookingId, send]);

  useEffect(() => { if (ready) send('theme', { light: resolved === 'light' }); }, [ready, resolved, send]);
  useEffect(() => {
    if (!dirty) return undefined;
    const beforeUnload = event => { event.preventDefault(); event.returnValue = ''; };
    const beforeLink = event => {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!link || link.target === '_blank' || link.origin !== window.location.origin || link.href === window.location.href) return;
      if (!window.confirm('Leave without exporting your changes?')) { event.preventDefault(); event.stopPropagation(); }
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', beforeLink, true);
    return () => { window.removeEventListener('beforeunload', beforeUnload); document.removeEventListener('click', beforeLink, true); };
  }, [dirty]);

  const chooseFile = async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (dirty && !window.confirm('Open another document and discard your changes?')) return;
    if (!/\.(pdf|docx)$/i.test(file.name)) { setError('Choose a PDF or DOCX file.'); return; }
    if (file.size > MAX_FILE_BYTES) { setError('Choose a file up to 10 MB.'); return; }
    const kind = /\.pdf$/i.test(file.name) ? 'pdf' : 'docx';
    if (kind === 'docx' && !window.confirm('The exported copy will contain text and an optional drawn signature. Formatting, images, tables and existing signatures will not be preserved. Your original stays unchanged. Continue?')) return;
    setError(''); setBusy(true);
    try {
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read the file.'));
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.readAsDataURL(file);
      });
      send('open', { document: { name: file.name, kind, base64 } });
    } catch (failure) { setError(failure.message || 'Could not open this file.'); setBusy(false); }
  };

  const newDocument = () => {
    if (dirty && !window.confirm('Create a new document and discard your changes?')) return;
    setError(''); send('new');
  };
  const button = 'min-h-11 rounded-xl px-4 font-bold text-sm border border-gray-500 disabled:opacity-50';

  return <div className="mx-auto max-w-5xl px-4 py-6">
    <div className="flex flex-wrap items-center gap-3 mb-4">
      <div className="flex-1 min-w-48"><h1 className="text-2xl font-black">Document editor</h1><p className="text-sm opacity-70">{opened?.name || 'Edit files privately in your browser'}</p></div>
      <input ref={picker} type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="hidden" onChange={chooseFile} />
      <button className={button} disabled={!!bookingId || !ready || busy} onClick={() => picker.current?.click()}>Open file</button>
      <button className={button} disabled={!!bookingId || !ready || busy} onClick={newDocument}>New document</button>
      <button className={`${button} bg-[#CDFF00] text-black border-transparent`} disabled={!ready || busy || !opened} onClick={() => { setError(''); send('export'); }}>Download copy</button>
    </div>
    {bookingId && <div className="mb-3 space-y-2"><p role="status">{syncStatus}</p><p className="text-sm opacity-70">Private to this buyer and seller. Both can add details and signatures. Keep this page open until changes are saved.</p><button className={button} onClick={async () => { try { await navigator.clipboard.writeText(`${window.location.origin}/documents?bookingId=${encodeURIComponent(bookingId)}`); setLinkCopied(true); } catch { setError('Could not copy the link. Copy this page address instead.'); } }}>{linkCopied ? 'Link copied' : 'Copy private workspace link'}</button>{originalUrl && <button className={button} onClick={async () => { try { const { data } = await api.get(`/bookings/${encodeURIComponent(bookingId)}/document`); window.location.assign(data.url); } catch { setError('Could not download the original.'); } }}>Download original</button>}</div>}
    {error && <p role="alert" className="mb-3 text-red-500">{error}</p>}
    <iframe ref={frame} title="Document editor" sandbox="allow-scripts" srcDoc={editorHtml} onLoad={() => send('ping')}
      className="w-full rounded-2xl border border-gray-500" style={{ height: 'min(78vh, 1050px)', minHeight: 560 }} />
  </div>;
}
