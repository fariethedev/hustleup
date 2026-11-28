import { useEffect, useRef, useState } from 'react';
import { Play, Pause } from 'lucide-react';
import { uploadUrl } from '../config';

const clock = (ms) => {
  const s = Math.max(0, Math.round((ms || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// Fixed pseudo-waveform per message, so every note has a stable, recognisable shape.
const bars = (seed) => {
  let x = [...String(seed || 'voice')].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7);
  return Array.from({ length: 28 }, () => { x = (x * 1103515245 + 12345) >>> 0; return 0.28 + ((x >>> 16) % 100) / 140; });
};

/**
 * A voice message: play/pause, a waveform that fills as it plays (click to seek), and the
 * time. Voice notes come from the mobile app as AAC (.m4a), which every modern browser plays.
 */
export default function VoiceNote({ src, durationMs, id, mine }) {
  const audio = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [total, setTotal] = useState(durationMs || 0);
  const [failed, setFailed] = useState(false);
  const [shape] = useState(() => bars(id || src));

  useEffect(() => () => audio.current?.pause(), []);

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) {
      // Only one note plays at a time across the conversation.
      document.querySelectorAll('audio[data-voice-note]').forEach((other) => { if (other !== a) other.pause(); });
      a.play().catch(() => setFailed(true));
    } else a.pause();
  };
  const seek = (e) => {
    const a = audio.current;
    if (!a || !total) return;
    const r = e.currentTarget.getBoundingClientRect();
    a.currentTime = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (total / 1000);
  };
  const progress = total ? Math.min(1, pos / total) : 0;
  const accent = mine ? '#CDFF00' : '#A78BFA';

  return (
    <div className="flex items-center gap-3 min-w-[220px] max-w-[300px] py-1">
      <audio
        ref={audio}
        data-voice-note
        src={uploadUrl(src)}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setPos(0); }}
        onTimeUpdate={(e) => setPos(e.currentTarget.currentTime * 1000)}
        onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d) && d > 0) setTotal(d * 1000); }}
        onError={() => setFailed(true)}
      />
      <button
        type="button"
        onClick={toggle}
        disabled={failed}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center text-black disabled:opacity-40"
        style={{ background: accent }}
      >
        {playing ? <Pause className="w-4 h-4" fill="currentColor" /> : <Play className="w-4 h-4 translate-x-[1px]" fill="currentColor" />}
      </button>
      <div className="flex-1 min-w-0">
        <div role="slider" tabIndex={0} aria-label="Voice message position" aria-valuemin={0} aria-valuemax={Math.round(total / 1000)} aria-valuenow={Math.round(pos / 1000)}
          onClick={seek}
          onKeyDown={(e) => {
            const a = audio.current; if (!a) return;
            if (e.key === 'ArrowRight') a.currentTime = Math.min(a.duration || 0, a.currentTime + 5);
            if (e.key === 'ArrowLeft') a.currentTime = Math.max(0, a.currentTime - 5);
            if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); }
          }}
          className="flex items-center gap-[3px] h-8 cursor-pointer"
        >
          {shape.map((h, i) => (
            <span key={i} className="flex-1 rounded-full transition-colors"
              style={{ height: `${Math.round(h * 100)}%`, background: i / shape.length < progress ? accent : 'rgba(255,255,255,0.28)' }} />
          ))}
        </div>
        <p className="text-[11px] text-gray-400 leading-none mt-0.5">
          {failed ? 'Could not play this voice message' : playing || pos > 0 ? clock(pos) : clock(total)}
        </p>
      </div>
    </div>
  );
}
