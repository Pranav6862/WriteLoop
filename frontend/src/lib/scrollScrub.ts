/**
 * Scroll-scrub engine — the scroll→time half of a "fly through the world"
 * hero, without the paid video chain.
 *
 * The technique the big studio sites use is simple: the page owns a long
 * vertical band, and scroll position is mapped onto *time* in something that can
 * be seeked — a camera path, or a pre-rendered clip. Scroll only drives time; the
 * motion itself is real, which is why it reads as a film rather than as parallax.
 *
 * This module is deliberately framework-agnostic and dependency-free:
 *
 *   attachScrollScrub({ el, onChange })  →  destroy()
 *
 * It reports 0..1 for how far `el` has travelled through the viewport, coalesced
 * into one rAF callback per frame (never one per scroll event), and it stops
 * reporting while the element is off-screen so a scrolled-past hero costs nothing.
 *
 * `scrubMedia` is the same idea pointed at a <video>. Nothing in the app renders
 * clips yet — if you ever generate them, that is the one function to call.
 */

export interface ScrubOptions {
  /** The element whose travel through the viewport drives progress. */
  el: HTMLElement;
  /** Receives 0 (just entering) … 1 (just leaving). */
  onChange: (progress: number) => void;
  /** Emit at most this often per frame (default: once per rAF). */
  clampToVisible?: boolean;
}

/** 0 when the top of `el` hits the bottom of the viewport, 1 when its bottom leaves the top. */
export const scrollProgress = (el: HTMLElement, viewport = window.innerHeight): number => {
  const rect = el.getBoundingClientRect();
  const span = rect.height + viewport;
  if (span <= 0) return 0;
  return Math.min(1, Math.max(0, (viewport - rect.top) / span));
};

export function attachScrollScrub({ el, onChange, clampToVisible = true }: ScrubOptions): () => void {
  let frame = 0;
  let last = -1;
  let visible = true;

  const emit = () => {
    frame = 0;
    if (clampToVisible && !visible) return;
    const next = scrollProgress(el);
    // Sub-pixel scroll jitter should not re-paint the world.
    if (Math.abs(next - last) < 0.0015) return;
    last = next;
    onChange(next);
  };

  const onScroll = () => {
    if (!frame) frame = requestAnimationFrame(emit);
  };

  let observer: IntersectionObserver | null = null;
  if (clampToVisible && typeof IntersectionObserver !== 'undefined') {
    observer = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true;
        if (visible) onScroll();
      },
      { rootMargin: '120px 0px' },
    );
    observer.observe(el);
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  window.addEventListener('orientationchange', onScroll);
  onScroll();

  return () => {
    if (frame) cancelAnimationFrame(frame);
    observer?.disconnect();
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onScroll);
    window.removeEventListener('orientationchange', onScroll);
  };
}

/**
 * Seek a <video> from scroll — the form the technique takes once real clips
 * exist. Seeks are coalesced the same way: never queue a second seek while the
 * decoder is still working on the first, which is what freezes scrubbing on
 * phones.
 */
export function scrubMedia(video: HTMLVideoElement): (progress: number) => void {
  let pending = 0;
  let seeking = false;
  const apply = () => {
    if (!Number.isFinite(video.duration) || video.duration <= 0) return;
    seeking = true;
    video.currentTime = Math.min(video.duration - 0.05, Math.max(0, pending * video.duration));
  };
  video.addEventListener('seeked', () => {
    seeking = false;
    if (pending >= 0) apply();
  });
  return (progress: number) => {
    pending = progress;
    if (!seeking) apply();
  };
}
