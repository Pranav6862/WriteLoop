/**
 * WriteLoop's motion layer.
 *
 * Deliberately dependency-free and deliberately narrow: everything here animates
 * `transform` and `opacity` only, so the browser can keep it on the compositor
 * and a phone never drops frames. One shared IntersectionObserver, one rAF
 * scheduler, and every effect collapses to a no-op under
 * `prefers-reduced-motion`.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';

/* ------------------------------------------------------------------ in view
 * Ambient motion should cost nothing while nobody is looking. One hook backs
 * both the parallax/cycle gates and the CSS play-state pauser. */
export function useInView<T extends HTMLElement>(margin = '0px') {
  const ref = useRef<T | null>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof window === 'undefined' || !('IntersectionObserver' in window)) {
      setInView(true);
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => setInView(entries[0]?.isIntersecting ?? false), {
      rootMargin: margin,
      threshold: 0.01,
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [margin]);
  return [ref, inView] as const;
}

/* ---------------------------------------------------------- ambient pause
 * Adds `.is-paused` to any [data-ambient] section that leaves the viewport, so
 * long-running loops (orbs, marquee, scrub) stop burning frames off-screen. */
export function useAmbientPause() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) return undefined;
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-ambient]'));
    if (!nodes.length) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          entry.target.classList.toggle('is-paused', !entry.isIntersecting);
        }
      },
      { rootMargin: '120px 0px' },
    );
    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, []);
}

/* ------------------------------------------------------------------ reduced
 * Checked once per mount; also re-checked live because the setting can change
 * while the tab is open. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return reduced;
}

/* ------------------------------------------------------------------- reveal
 * One observer for the whole page. Elements start hidden only when JS is
 * running (html.js), so a no-JS or bot render never sees empty space. */
let sharedObserver: IntersectionObserver | null = null;
const getObserver = () => {
  if (typeof window === 'undefined' || !('IntersectionObserver' in window)) return null;
  if (!sharedObserver) {
    sharedObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add('is-in');
          entry.target.setAttribute('data-reveal', 'done');
          sharedObserver?.unobserve(entry.target);
        }
      },
      // Fire slightly before fully visible so the reveal never feels late.
      { rootMargin: '0px 0px -12% 0px', threshold: 0.08 },
    );
  }
  return sharedObserver;
};

export interface RevealProps {
  children?: React.ReactNode;
  className?: string;
  /** ms — use 60/120/180 for staggered siblings */
  delay?: number;
  /** entrance style */
  variant?: 'up' | 'fade' | 'left' | 'right' | 'scale' | 'mask';
  as?: 'div' | 'section' | 'li' | 'span' | 'h2' | 'p' | 'article';
}

export const Reveal = ({ children, className, delay = 0, variant = 'up', as = 'div' }: RevealProps) => {
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const observer = getObserver();
    if (!observer) {
      node.classList.add('is-in');
      return undefined;
    }
    observer.observe(node);
    return () => observer.unobserve(node);
  }, []);

  const Tag = as as 'div';
  return (
    <Tag
      ref={ref as React.Ref<HTMLDivElement>}
      data-reveal="wait"
      className={clsx('rv', `rv-${variant}`, className)}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </Tag>
  );
};

/* ------------------------------------------------------------------ counter
 * Numbers count up once, then stay put. Reduced motion = final value, no tween. */
export const Counter = ({
  to,
  prefix = '',
  suffix = '',
  decimals = 0,
  duration = 1100,
  className,
}: {
  to: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  duration?: number;
  className?: string;
}) => {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLSpanElement | null>(null);
  const [value, setValue] = useState(reduced ? to : 0);

  useEffect(() => {
    if (reduced) {
      setValue(to);
      return undefined;
    }
    const node = ref.current;
    if (!node || typeof window.requestAnimationFrame !== 'function') {
      setValue(to);
      return undefined;
    }
    let raf = 0;
    let started = 0;
    let fired = false;
    const run = () => {
      if (fired) return;
      fired = true;
      const step = (now: number) => {
        if (!started) started = now;
        const t = Math.min(1, (now - started) / duration);
        const eased = 1 - Math.pow(1 - t, 3); // ease-out cubic
        setValue(to * eased);
        if (t < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };

    // Its own observer, because unlike Reveal this one has to *start* a tween
    // rather than flip a class, and it must unobserve after firing.
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          run();
          observer.disconnect();
        }
      },
      { threshold: 0.4 },
    );
    observer.observe(node);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [duration, reduced, to]);

  return (
    <span ref={ref} data-reveal="wait" className={clsx('rv rv-fade inline-block', className)}>
      {prefix}
      {value.toFixed(decimals)}
      {suffix}
    </span>
  );
};

/* ------------------------------------------------------------------- marquee
 * Duplicated list + CSS translate, so the loop is seamless and free. Pauses on
 * hover/focus because a moving target you want to read is a usability bug. */
export const Marquee = ({
  items,
  speed = 38,
  className,
  reverse = false,
}: {
  items: string[];
  speed?: number; // seconds per loop
  className?: string;
  reverse?: boolean;
}) => (
  <div className={clsx('mq', className)} style={{ ['--mq-speed' as string]: `${speed}s` }}>
    <div className={clsx('mq-track', reverse && 'mq-reverse')}>
      {[0, 1].map((copy) => (
        <ul key={copy} className="mq-set" aria-hidden={copy === 1}>
          {items.map((item) => (
            <li key={item} className="mq-item">
              <span className="mq-dot" aria-hidden />
              {item}
            </li>
          ))}
        </ul>
      ))}
    </div>
  </div>
);

/* ------------------------------------------------------------------ parallax
 * Writes CSS vars (--px/--py) on the element; transform lives in CSS. Touch
 * devices and reduced-motion users get nothing, which is the correct answer. */
export function useParallax<T extends HTMLElement>(strength = 12) {
  const [ref, inView] = useInView<T>('80px 0px');
  const reduced = useReducedMotion();

  useEffect(() => {
    const node = ref.current;
    if (!node || reduced || !inView) return undefined;
    if (window.matchMedia?.('(pointer: coarse)')?.matches) return undefined;

    let frame = 0;
    let targetX = 0;
    let targetY = 0;
    let x = 0;
    let y = 0;

    const onMove = (event: PointerEvent) => {
      const rect = node.getBoundingClientRect();
      targetX = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      targetY = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
      if (!frame) loop();
    };

    const loop = () => {
      frame = requestAnimationFrame(loop);
      x += (targetX - x) * 0.08;
      y += (targetY - y) * 0.08;
      node.style.setProperty('--px', (x * strength).toFixed(2));
      node.style.setProperty('--py', (y * strength).toFixed(2));
      if (Math.abs(targetX - x) < 0.01 && Math.abs(targetY - y) < 0.01 && frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      if (frame) cancelAnimationFrame(frame);
      node.style.setProperty('--px', '0');
      node.style.setProperty('--py', '0');
    };
  }, [inView, reduced, strength]);

  return ref;
}

/* ------------------------------------------------------------- scroll state
 * Used for the nav shrink + a hairline progress bar. Passive listener, rAF
 * batched, and it only publishes when a bucket actually changes. */
export function useScrollState() {
  const [progress, setProgress] = useState(0);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const doc = document.documentElement;
        const max = doc.scrollHeight - doc.clientHeight;
        const y = window.scrollY || doc.scrollTop || 0;
        setScrolled(y > 24);
        setProgress(max > 0 ? Math.min(1, y / max) : 0);
        ticking = false;
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return { progress, scrolled };
}

/* --------------------------------------------------------- active section
 * Highlights the nav item for whatever is on screen. Cheap: one observer,
 * id-based, no scroll math. */
export function useActiveSection(ids: string[]) {
  const [active, setActive] = useState<string>('');
  const key = useMemo(() => ids.join('|'), [ids]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) return undefined;
    const list = key ? key.split('|') : [];
    const nodes = list.map((id) => document.getElementById(id)).filter(Boolean) as HTMLElement[];
    if (!nodes.length) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (visible?.target?.id) setActive(visible.target.id);
      },
      { rootMargin: '-45% 0px -45% 0px', threshold: [0, 0.25, 0.6] },
    );
    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [key]);

  return active;
}

/* ---------------------------------------------------------------- roll text
 * For a label whose *value* changes (render stage, engine status). Remounting
 * on the key replays a short upward roll, so the change is noticed without
 * anyone having to diff two strings. */
export const RollText = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <span key={String(children)} className={clsx('roll-in inline-block', className)}>
    {children}
  </span>
);

/* --------------------------------------------------------- cycling readout
 * The hero monitor pretends to be rendering. It is a mock, and it says so — but
 * it should move like the real thing, which cycles through the studio's own
 * stage names. */
export function useCycle<T>(values: T[], intervalMs = 2600, active = true): T {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (reduced || !active || values.length < 2) return undefined;
    const id = window.setInterval(() => setIndex((i) => (i + 1) % values.length), intervalMs);
    return () => window.clearInterval(id);
  }, [active, intervalMs, reduced, values.length]);
  return values[reduced || !values.length ? 0 : index % Math.max(1, values.length)];
}

/**
 * Opt every `data-reveal="wait"` element on the page into the shared observer,
 * including ones that are just a className on existing markup. Keeps the landing
 * page readable — no wrapper divs sprinkled through every section.
 */
export function useAutoReveal(deps: unknown[] = []) {
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const observer = getObserver();
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal="wait"]'));
    if (!observer) {
      nodes.forEach((node) => node.classList.add('is-in'));
      return undefined;
    }
    nodes.forEach((node) => observer.observe(node));
    return () => nodes.forEach((node) => observer.unobserve(node));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/**
 * Two glyphs sharing one slot. The active one is opaque and settled, the other
 * sits in the same grid cell at zero opacity, slightly scaled and blurred — so
 * a control can change meaning (mic / mic-off, eye / eye-off) without the
 * button ever resizing.
 */
export const IconSwap = ({ off, on, active }: { off: ReactNode; on: ReactNode; active: boolean }) => (
  <span className="ic-swap">
    <span className={active ? 'is-out' : 'is-in'}>{off}</span>
    <span className={active ? 'is-in' : 'is-out'}>{on}</span>
  </span>
);
