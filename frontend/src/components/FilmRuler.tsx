import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * A draggable film ruler — the hero and the contact sheet both need one, and a
 * `<input type="range">` cannot show time.
 *
 * Hand-ported from Bencho's "Time scrubber" block (github.com/cabralorenzo/bencho,
 * MIT, Lorenzo Cabra), and rebuilt against this repo's tokens instead of its
 * dependencies. Three ideas were worth taking whole:
 *
 * 1. ONE SPRING for the throw and the snap. On release the landing is decided
 *    immediately — where the ruler would coast at the speed it was let go, rounded
 *    to the nearest step — and one spring carries it there starting with the
 *    hand's own velocity. So a flick coasts, a slow release settles, and there is
 *    no seam between gliding and snapping because they are the same motion.
 * 2. A DIAL SEEN FROM THE FRONT. Ticks near the playhead stand tall and bright and
 *    fall away toward the edges in height and in ink, which is what makes a flat
 *    strip read as the face of a wheel rather than a progress bar.
 * 3. The loop parks itself. Nothing is scheduled once the value has settled, so a
 *    page at rest costs no frames.
 *
 * It is also a real slider: role/aria-valuetext for screen readers, arrows and
 * Page/Home/End for keyboards, and it never moves on its own.
 */
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/* how long the throw is kept after release, in milliseconds of hand speed */
const THROW = 90;
const STIFFNESS = 0.16;
const DECAY = 0.74;

const timecode = (s: number) => `0:${String(Math.floor(s)).padStart(2, '0')}.${String(Math.round((s % 1) * 10))}`;

export const FilmRuler = ({
  seconds,
  value,
  onChange,
  label,
  step = 0.1,
  ticks = 27,
}: {
  seconds: number;
  value: number;
  onChange: (seconds: number) => void;
  label: string;
  step?: number;
  ticks?: number;
}) => {
  const track = useRef<HTMLDivElement | null>(null);
  const head = useRef<HTMLDivElement | null>(null);
  const tickRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const shown = useRef<HTMLSpanElement | null>(null);
  const at = useRef(value);
  const vel = useRef(0);
  const target = useRef(value);
  const raf = useRef(0);
  const dragging = useRef(false);
  const last = useRef({ x: 0, t: 0, v: 0 });
  const [settled, setSettled] = useState(value);

  const paint = useCallback(() => {
    const p = seconds > 0 ? clamp(at.current / seconds, 0, 1) : 0;
    if (head.current) head.current.style.left = `${(p * 100).toFixed(2)}%`;
    // ticks fall away from the playhead — near it they stand, far off they shrink
    for (let i = 0; i < tickRefs.current.length; i += 1) {
      const el = tickRefs.current[i];
      if (!el) continue;
      const d = Math.abs(i / (tickRefs.current.length - 1 || 1) - p);
      const near = clamp(1 - d * 3.1, 0, 1);
      el.style.height = `${4 + near * 13}px`;
      el.style.opacity = `${0.2 + near * 0.68}`;
      el.style.transform = `scaleY(${(0.7 + near * 0.6).toFixed(3)})`;
    }
    const rounded = Math.round(at.current / step) * step;
    if (shown.current) shown.current.textContent = timecode(at.current);
    setSettled((prev) => (Math.abs(prev - rounded) >= step ? rounded : prev));
  }, [seconds, step]);

  const stop = () => {
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = 0;
  };

  const run = useCallback(() => {
    stop();
    let prev = 0;
    const tickFn = (t: number) => {
      const dt = prev ? clamp((t - prev) / 16.67, 0, 2.5) : 1;
      prev = t;
      if (!dragging.current) {
        vel.current += (target.current - at.current) * STIFFNESS * dt;
        vel.current *= Math.pow(DECAY, dt);
        at.current += vel.current * dt;
      }
      paint();
      const done = Math.abs(target.current - at.current) < 0.002 && Math.abs(vel.current) < 0.002;
      if (done) {
        at.current = target.current;
        vel.current = 0;
        paint();
        onChange(Number(target.current.toFixed(3)));
        raf.current = 0;
        return;
      }
      raf.current = requestAnimationFrame(tickFn);
    };
    raf.current = requestAnimationFrame(tickFn);
  }, [onChange, paint]);

  /* external resets (the hero's auto-cycle) come in through value */
  useEffect(() => {
    if (dragging.current) return;
    if (Math.abs(at.current - value) > 0.001 && !raf.current) {
      at.current = value;
      target.current = value;
      paint();
    }
  }, [value, paint]);

  useEffect(() => {
    paint();
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const seekFrom = (clientX: number) => {
    const el = track.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const p = clamp((clientX - r.left) / Math.max(1, r.width), 0, 1);
    const now = performance.now();
    const dt = Math.max(8, now - last.current.t);
    const v = (clientX - last.current.x) / dt; // px per ms
    last.current = { x: clientX, t: now, v: dragging.current ? v : 0 };
    const next = p * seconds;
    at.current = next;
    target.current = next;
    paint();
  };

  return (
    <div className="flex items-center gap-3">
      <div
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={seconds}
        aria-valuenow={Number(settled.toFixed(2))}
        aria-valuetext={`${timecode(settled)} of ${timecode(seconds)}`}
        className="ruler hairline flex-1 rounded-[3px] bg-black/40"
        onPointerDown={(e) => {
          dragging.current = true;
          stop();
          last.current = { x: e.clientX, t: performance.now(), v: 0 };
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          seekFrom(e.clientX);
        }}
        onPointerMove={(e) => {
          if (dragging.current) seekFrom(e.clientX);
        }}
        onPointerUp={(e) => {
          if (!dragging.current) return;
          dragging.current = false;
          (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
          // v is px per ms; convert with the ruler's own scale, then keep a short
          // lookahead of the hand's speed so a flick coasts and a slow release does not
          const width = track.current?.clientWidth || 0;
          const perPx = width > 0 ? seconds / width : 0;
          const coast = at.current + last.current.v * THROW * perPx;
          target.current = clamp(Math.round(coast / step) * step, 0, seconds);
          run();
        }}
        onPointerCancel={() => {
          dragging.current = false;
          target.current = clamp(Math.round(at.current / step) * step, 0, seconds);
          run();
        }}
        onKeyDown={(e) => {
          const big = e.shiftKey ? 1 : step;
          const move = (to: number) => {
            e.preventDefault();
            const next = clamp(Math.round(to / step) * step, 0, seconds);
            target.current = next;
            run();
            onChange(next);
          };
          if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') move(at.current - big);
          else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') move(at.current + big);
          else if (e.key === 'Home') move(0);
          else if (e.key === 'End') move(seconds);
          else if (e.key === 'PageDown') move(at.current - 1);
          else if (e.key === 'PageUp') move(at.current + 1);
        }}
      >
        <div className="absolute inset-0 flex items-end justify-between px-[3px] pb-[3px]" aria-hidden>
          {Array.from({ length: ticks }).map((_, i) => (
            <span
              key={i}
              className="ruler-tick"
              ref={(el) => {
                tickRefs.current[i] = el;
              }}
            />
          ))}
        </div>
        <div ref={head} className="ruler-head" aria-hidden />
      </div>
      <span ref={shown} className="osd w-[54px] shrink-0 text-right text-white/65">
        {timecode(value)}
      </span>
    </div>
  );
};
