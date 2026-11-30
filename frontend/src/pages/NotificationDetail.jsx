import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { ArrowLeft, BellRing, ArrowRight, Clock } from 'lucide-react';
import { notificationsApi } from '../api/client';
import { selectIsAuthenticated } from '../store/authSlice';
import { guideFor } from '../utils/notificationGuide';
import { notificationLink } from '../utils/notificationLinks';

/**
 * One notification, explained: the full message, what it means, what to do next and a
 * button to the thing it is about. Clicking a notification in the bell opens this page.
 */
export default function NotificationDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isAuthenticated = useSelector(selectIsAuthenticated);
  const [n, setN] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isAuthenticated) { navigate('/login'); return; }
    let cancelled = false;
    notificationsApi.get(id)
      .then((r) => r.data)
      // Older servers have no single-notification endpoint; fall back to the list.
      .catch(() => notificationsApi.getAll().then((r) => (r.data || []).find((x) => String(x.id) === String(id))))
      .then((found) => {
        if (cancelled) return;
        if (!found) { setError('This notification no longer exists.'); return; }
        setN(found);
        if (!found.read) notificationsApi.markRead(found.id).catch(() => {});
      })
      .catch(() => { if (!cancelled) setError('Could not load this notification.'); });
    return () => { cancelled = true; };
  }, [id, isAuthenticated, navigate]);

  const guide = guideFor(n);
  const link = notificationLink(n);
  const when = n?.createdAt ? new Date(n.createdAt).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

  return (
    <div className="min-h-screen max-w-2xl mx-auto px-4 sm:px-6 py-8 text-white">
      <button type="button" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/dashboard?tab=notifications'))}
        className="inline-flex min-h-11 items-center gap-2 text-sm text-gray-300 hover:text-white">
        <ArrowLeft className="w-4 h-4" aria-hidden /> Back
      </button>

      {error ? (
        <div className="mt-6 rounded-3xl border border-white/10 bg-white/[0.03] p-8 text-center">
          <BellRing className="w-8 h-8 mx-auto text-gray-500" aria-hidden />
          <p className="mt-3 text-base">{error}</p>
          <Link to="/dashboard?tab=notifications" className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-[#CDFF00] hover:underline">See all notifications</Link>
        </div>
      ) : !n ? (
        <div className="mt-16 flex justify-center"><div className="w-6 h-6 border-2 border-[#CDFF00]/20 border-t-[#CDFF00] rounded-full animate-spin" /></div>
      ) : (
        <article className="mt-4 rounded-3xl border border-white/10 bg-[var(--surface-card,#111)] p-6 sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#CDFF00]">{guide.label}</p>
          <h1 className="mt-2 text-2xl sm:text-3xl font-bold leading-tight">{n.title || guide.label}</h1>
          {when && <p className="mt-2 flex items-center gap-1.5 text-sm text-gray-400"><Clock className="w-4 h-4" aria-hidden />{when}</p>}

          {n.message && <p className="mt-5 whitespace-pre-line break-words text-base leading-relaxed text-gray-100">{n.message}</p>}

          <section className="mt-6 rounded-2xl bg-white/[0.04] border border-white/10 p-5">
            <h2 className="text-sm font-bold">What this means</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-gray-300">{guide.about}</p>
            {guide.next.length > 0 && <>
              <h2 className="mt-4 text-sm font-bold">What to do next</h2>
              <ul className="mt-1.5 space-y-1.5 text-sm leading-relaxed text-gray-300 list-disc pl-5">
                {guide.next.map((step) => <li key={step}>{step}</li>)}
              </ul>
            </>}
          </section>

          <div className="mt-6 flex flex-wrap gap-3">
            {link && guide.action && (
              <Link to={link} className="inline-flex min-h-11 items-center gap-2 px-5 rounded-xl bg-[#CDFF00] text-black text-sm font-semibold hover:brightness-105">
                {guide.action} <ArrowRight className="w-4 h-4" aria-hidden />
              </Link>
            )}
            <Link to="/dashboard?tab=notifications" className="inline-flex min-h-11 items-center px-5 rounded-xl border border-white/15 text-sm text-gray-200 hover:bg-white/5">
              All notifications
            </Link>
          </div>
        </article>
      )}
    </div>
  );
}
