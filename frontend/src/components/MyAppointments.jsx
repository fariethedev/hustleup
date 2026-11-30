import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck, MapPin, Clock, Store } from 'lucide-react';
import { shopAppointmentsApi, dispatchToast } from '../api/client';
import { formatPrice } from '../utils/constants';

const when = (iso) => (iso ? new Date(iso).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Time to be confirmed');
const mapsLink = (address, city) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([address, city].filter(Boolean).join(', '))}`;

/**
 * The customer's own appointments (a haircut, a salon visit): what, when, and where to go.
 * Bookings with a shop are confirmed the moment they are made, so this is the customer's
 * reminder and the only place the address is written down for them.
 */
export default function MyAppointments() {
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    shopAppointmentsApi.mine().then((r) => setItems(Array.isArray(r.data) ? r.data : [])).catch(() => setItems([]));
  }, []);

  const now = Date.now();
  const upcoming = items
    .filter((a) => a.status === 'CONFIRMED' && (!a.endTime || Date.parse(a.endTime) > now))
    .sort((a, b) => (Date.parse(a.startTime) || 0) - (Date.parse(b.startTime) || 0));
  if (upcoming.length === 0) return null;

  const cancel = async (a) => {
    if (!window.confirm(`Cancel your ${a.serviceName} at ${a.shopName || 'the shop'}? The slot is freed for someone else.`)) return;
    setBusy(a.id);
    try {
      await shopAppointmentsApi.cancel(a.id);
      setItems((prev) => prev.map((x) => (x.id === a.id ? { ...x, status: 'CANCELLED' } : x)));
      dispatchToast('Appointment cancelled. The shop has been told.', 'success');
    } catch (e) {
      dispatchToast(e.response?.data?.error || 'Could not cancel it.', 'error');
    } finally { setBusy(null); }
  };

  return (
    <section aria-label="Your appointments" className="mb-6">
      <h3 className="text-lg font-bold text-white mb-3">Your appointments</h3>
      <ul className="space-y-2.5">
        {upcoming.map((a) => (
          <li key={a.id} className="rounded-3xl border border-sky-400/30 bg-sky-400/[0.07] p-5">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-400/15 text-sky-300"><CalendarCheck className="w-5 h-5" aria-hidden /></span>
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-300">Confirmed</p>
                <p className="text-lg font-bold text-white">{a.serviceName}</p>
                <p className="flex items-center gap-2 text-sm text-white"><Clock className="w-4 h-4 shrink-0 text-gray-400" aria-hidden />{when(a.startTime)}</p>
                <p className="flex items-center gap-2 text-sm text-gray-300"><Store className="w-4 h-4 shrink-0 text-gray-400" aria-hidden />
                  <Link to={`/shop/${a.shopSlug || a.shopId}`} className="hover:underline">{a.shopName || 'Shop'}</Link>
                  {a.price != null && <span className="text-gray-400">· {formatPrice(a.price, a.currency || 'PLN')}</span>}
                </p>
                {a.shopAddress ? (
                  <a href={mapsLink(a.shopAddress, a.shopCity)} target="_blank" rel="noopener noreferrer" className="flex items-start gap-2 text-sm text-white hover:underline">
                    <MapPin className="w-4 h-4 mt-0.5 shrink-0 text-sky-300" aria-hidden />
                    <span className="whitespace-pre-line break-words">{a.shopAddress}{a.shopCity ? `, ${a.shopCity}` : ''} <span className="text-sky-300">· Directions</span></span>
                  </a>
                ) : (
                  <p className="flex items-start gap-2 text-sm text-amber-300"><MapPin className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />{a.shopCity ? `${a.shopCity}. ` : ''}The shop has not added its address yet. Message them to ask where to go.</p>
                )}
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" disabled={busy === a.id} onClick={() => cancel(a)} className="min-h-11 px-4 rounded-xl border border-white/15 text-sm text-gray-200 hover:bg-white/5 disabled:opacity-50">
                {busy === a.id ? 'Cancelling…' : 'Cancel appointment'}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
