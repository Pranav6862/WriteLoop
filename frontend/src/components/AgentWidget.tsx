/**
 * The embeddable 3D agent.
 *
 * Everything visual runs in this browser tab: Three.js draws the body, the
 * Web Speech API gives it a voice, and only the plain text of the conversation
 * goes to the backend for a reply. That is the whole reason a talking agent on
 * your site costs nothing — there is no avatar renderer, no TTS vendor, no
 * per-minute bill.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { IconSwap, useReducedMotion } from './Motion';
import { attachScrollScrub } from '../lib/scrollScrub';
import {
  Check,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import { AgentAvatar, neutralFrame } from '../three/avatar';
import { AudioLevelLipsync, SpeechLipsync, thinkingFrame } from '../lib/lipsync';
import { listen, speak, sttSupported, stopSpeaking, ttsSupported, waitForVoices } from '../lib/speech';
import { apiError } from '../api/axios';
import { AgentPersona, AgentReplyResponse, replyFromAgent } from '../lib/agent';

export type AgentPhase = 'booting' | 'idle' | 'listening' | 'thinking' | 'speaking' | 'unavailable';

interface ChatTurn {
  role: 'user' | 'agent';
  text: string;
}

export interface AgentWidgetProps {
  /** published preset token — wins over `persona` */
  presetToken?: string;
  persona?: AgentPersona | null;
  personas?: AgentPersona[];
  onPersonaChange?: (id: string) => void;
  /** name shown in the header when no preset config exists */
  title?: string;
  subtitle?: string;
  accent?: string;
  /** GLB with ARKit blendshapes; falls back to the built-in host if absent */
  avatarGlb?: string | null;
  voice?: { lang?: string; rate?: number; pitch?: number };
  /** hide persona switching + reset, for tight embeds */
  compact?: boolean;
  className?: string;
  /** fired whenever the agent answers, so a host page can log conversions */
  onAnswer?: (reply: AgentReplyResponse) => void;
  /** server is in AGENT_STUB mode: label the replies before anyone is fooled */
  stub?: boolean;
  height?: number | string;
}

const PHASE_LABEL: Record<AgentPhase, string> = {
  booting: 'warming up',
  idle: 'ready',
  listening: 'listening…',
  thinking: 'thinking…',
  speaking: 'speaking',
  unavailable: 'offline',
};

const AgentWidget = (props: AgentWidgetProps) => {
  const {
    presetToken,
    persona,
    personas,
    onPersonaChange,
    title,
    subtitle,
    accent = '#3563ff',
    avatarGlb,
    voice,
    compact = false,
    className,
    onAnswer,
    stub = false,
    height,
  } = props;

  const stageRef = useRef<HTMLDivElement | null>(null);
  const avatarRef = useRef<AgentAvatar | null>(null);
  const lipsyncRef = useRef(new SpeechLipsync(voice?.rate ?? 1));
  const audioSyncRef = useRef<AudioLevelLipsync | null>(null);
  const stopSpeakRef = useRef<() => void>(() => {});
  const micRef = useRef<{ stop: () => void } | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const [phase, setPhase] = useState<AgentPhase>('booting');
  const [noWebGL, setNoWebGL] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState('');
  const [interim, setInterim] = useState('');
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [morphInfo, setMorphInfo] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  // bumped once per answer so the speaking bloom replays instead of sticking
  const [speakSeq, setSpeakSeq] = useState(0);
  const [suggest, setSuggest] = useState<string[]>([]);
  // 'model' = a real completion, 'stub' = scripted by the server, 'offline' =
  // assembled from the persona's own notes because no provider answered. All
  // three are labelled in the UI; none of them pretend to be the others.
  const [answerSource, setAnswerSource] = useState<'model' | 'stub' | 'offline'>(stub ? 'stub' : 'model');
  const [stubNote, setStubNote] = useState<string | null>(
    stub
      ? 'This agent is running in stub mode: replies are scripted so the body and voice can be tested without a model.'
      : null,
  );

  const reduced = useReducedMotion();
  const hasTTS = useMemo(() => ttsSupported(), []);
  const hasSTT = useMemo(() => sttSupported(), []);

  const lang = voice?.lang || persona?.voice?.lang || 'en-US';
  const rate = voice?.rate ?? persona?.voice?.rate ?? 1;
  const pitch = voice?.pitch ?? persona?.voice?.pitch ?? 1;
  const header = title || persona?.name || 'WriteLoop agent';
  const role = subtitle || persona?.role || 'Ask me anything';

  /* ----------------------------------------------------------- 3D bootstrap */
  useEffect(() => {
    const host = stageRef.current;
    if (!host) return undefined;

    let avatar: AgentAvatar | null = null;
    try {
      avatar = AgentAvatar.create(host, accent);
      avatarRef.current = avatar;
      setPhase('idle');
    } catch {
      // WebGL blocked / software rendering off: the transcript still works.
      setNoWebGL(true);
      setPhase(hasTTS ? 'idle' : 'unavailable');
    }

    const onResize = () => avatar?.resize();
    window.addEventListener('resize', onResize);
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(onResize);
      observer.observe(host);
      return () => {
        window.removeEventListener('resize', onResize);
        observer.disconnect();
        avatar?.dispose();
        avatarRef.current = null;
      };
    }
    return () => {
      window.removeEventListener('resize', onResize);
      avatar?.dispose();
      avatarRef.current = null;
    };
  }, [accent, hasTTS]);

  /* ------------------------------------------------------------- accents */
  useEffect(() => {
    avatarRef.current?.setAccent(accent);
  }, [accent]);

  /* ------------------------------------------------------- custom GLB */
  useEffect(() => {
    const avatar = avatarRef.current;
    if (!avatar) return;
    let cancelled = false;
    (async () => {
      if (avatarGlb) {
        const result = await avatar.loadAvatar(avatarGlb);
        if (cancelled) return;
        setMorphInfo(
          result.ok
            ? result.detail ?? (result.morphs ? `${result.morphs} blendshapes mapped` : null)
            : result.detail ?? 'Avatar failed to load',
        );
      } else {
        avatar.useBuiltinAvatar();
        setMorphInfo(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [avatarGlb]);

  /* ----------------------------------------------- face animation driver */
  useEffect(() => {
    let raf = 0;
    let prev = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const avatar = avatarRef.current;
      if (!avatar) return;
      const dt = Math.min(now - prev, 120);
      prev = now;

      if (phase === 'speaking') {
        const out = lipsyncRef.current.advance(dt);
        const extra = audioSyncRef.current ? audioSyncRef.current.advance(dt) : null;
        avatar.drive({
          jawOpen: Math.max(out.jawOpen, extra?.jawOpen ?? 0),
          mouthWidth: out.mouthWidth,
          mouthPucker: out.mouthPucker,
          energy: Math.max(out.energy, extra?.energy ?? 0),
          browRaise: 0.35 + out.energy * 0.35,
          mouthCurve: 0.25,
        });
      } else if (phase === 'thinking') {
        avatar.drive(thinkingFrame(now / 1000));
      } else if (phase === 'listening') {
        avatar.drive({ ...neutralFrame(), mouthCurve: 0.2, browRaise: 0.25, energy: 0.28, gazeY: 0 });
      } else if (phase === 'idle') {
        avatar.drive({ ...neutralFrame(), energy: 0.14, browRaise: 0.18 });
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  /* -------------------------------------------------------- voice warm-up */
  useEffect(() => {
    let cancelled = false;
    waitForVoices().then(() => {
      if (cancelled || !hasTTS) return;
      // Nothing to say yet — just make sure the voice list has settled.
      setVoiceNote(window.speechSynthesis.getVoices().length ? null : 'No system voices found in this browser.');
    });
    return () => {
      cancelled = true;
    };
  }, [hasTTS]);

  useEffect(() => () => {
    stopSpeaking();
    micRef.current?.stop();
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [turns, interim]);

  /* -------------------------------------------------------- scroll-scrubbed camera */
  // The widget's own travel through the viewport drives a slow camera arc. No
  // extra scroll height, no layout change - it is motion layered onto what is
  // already there, and it is off entirely under prefers-reduced-motion.
  useEffect(() => {
    const host = stageRef.current;
    if (!host || reduced) return undefined;
    const stop = attachScrollScrub({
      el: host,
      onChange: (progress) => avatarRef.current?.setScrub(progress),
    });
    return () => {
      stop();
      avatarRef.current?.setScrub(null);
    };
  }, [reduced]);

  /* ------------------------------------------------------------- speaking */
  const say = useCallback(
    (text: string) => {
      const avatar = avatarRef.current;
      if (muted || !hasTTS) {
        // Still animate a mouth so the silent widget does not look frozen.
        if (!muted && hasTTS === false) setVoiceNote('This browser cannot synthesise speech — the answer is shown as text.');
        lipsyncRef.current.stop();
        audioSyncRef.current = null;
        avatar?.setMood('neutral');
        setPhase('idle');
        return;
      }
      setPhase('speaking');
      setSpeakSeq((n) => n + 1);
      lipsyncRef.current = new SpeechLipsync(rate);
      lipsyncRef.current.start(text);
      const handle = speak(text, {
        lang,
        rate,
        pitch,
        onBoundary: (charIndex) => lipsyncRef.current.resync(charIndex),
        onEnd: () => {
          lipsyncRef.current.stop();
          audioSyncRef.current = null;
          avatarRef.current?.setMood('neutral');
          avatarRef.current?.drive({ energy: 0.16, jawOpen: 0.05 });
          setPhase('idle');
        },
        onError: (message) => {
          setVoiceNote(message);
          setPhase('idle');
        },
      });
      stopSpeakRef.current = handle.stop;
    },
    [hasTTS, lang, muted, pitch, rate],
  );

  /* ---------------------------------------------------------------- asking */
  const send = useCallback(
    async (raw: string) => {
      const message = raw.trim();
      if (!message || phase === 'thinking') return;

      setError(null);
      micRef.current?.stop();
      micRef.current = null;
      setInterim('');
      stopSpeakRef.current();
      lipsyncRef.current.stop();

      const history: { role: 'user' | 'assistant'; content: string }[] = turns
        .slice(-8)
        .map((turn) => ({ role: turn.role === 'agent' ? 'assistant' : 'user', content: turn.text }));

      setTurns((prev) => [...prev, { role: 'user', text: message }]);
      setDraft('');
      setPhase('thinking');
      avatarRef.current?.setMood('thinking');

      try {
        const response = await replyFromAgent({
          message,
          persona: persona?.id,
          preset: presetToken,
          history,
        });
        setRemaining(response.remaining_this_minute ?? null);
        setSuggest(response.suggestions ?? []);
        const source =
          response.provider === 'stub' ? 'stub' : response.provider === 'offline' ? 'offline' : 'model';
        setAnswerSource(source);
        if (source === 'stub') {
          setStubNote('Scripted stub replies (AGENT_STUB=true on the server) — the 3D body and the voice are real, the words are not.');
        } else if (source === 'offline') {
          setStubNote('No language model is reachable from this server, so this was assembled from the notes the site owner wrote. The body, the lip-sync and the voice are still real.');
        } else {
          setStubNote(null);
        }
        setTurns((prev) => [...prev, { role: 'agent', text: response.reply }]);
        onAnswer?.(response);
        say(response.reply);
      } catch (err) {
        const detail = apiError(err, 'The agent could not answer just now.');
        setError(detail);
        setPhase('idle');
        avatarRef.current?.setMood('sorry');
        // Say the failure out loud too — a silent robot is worse than an honest one.
        if (!muted && hasTTS) say(detail.split('.')[0] + '.');
        else setPhase('idle');
      }
    },
    [hasTTS, muted, persona?.id, phase, presetToken, say, turns, onAnswer],
  );

  /* ------------------------------------------------------------------ mic */
  const toggleMic = useCallback(() => {
    if (micRef.current) {
      micRef.current.stop();
      micRef.current = null;
      setPhase('idle');
      return;
    }
    if (!hasSTT) {
      setError('This browser has no speech recognition — type your question instead.');
      return;
    }
    stopSpeakRef.current();
    lipsyncRef.current.stop();
    setInterim('');
    micRef.current = listen(lang, {
      onStart: () => setPhase('listening'),
      onInterim: (text) => setInterim(text),
      onFinal: (text) => {
        setInterim('');
        micRef.current = null;
        void send(text);
      },
      onEnd: () => {
        micRef.current = null;
        setInterim('');
        setPhase((current) => (current === 'listening' ? 'idle' : current));
      },
      onError: (message) => {
        micRef.current = null;
        setInterim('');
        setError(message);
        setPhase('idle');
      },
    });
  }, [hasSTT, lang, send]);

  const reset = useCallback(() => {
    stopSpeaking();
    micRef.current?.stop();
    micRef.current = null;
    lipsyncRef.current.stop();
    setTurns([]);
    setSuggest([]);
    setError(null);
    setPhase('idle');
    avatarRef.current?.setMood('neutral');
  }, []);

  const greet = useCallback(() => {
    const line = persona?.tagline || 'Ready when you are.';
    setTurns([{ role: 'agent', text: line }]);
    say(line);
  }, [persona?.tagline, say]);

  const busy = phase === 'thinking';
  const dotColor =
    phase === 'speaking' ? 'bg-neon-cyan' : phase === 'thinking' ? 'bg-neon-amber' : phase === 'listening' ? 'bg-neon-lime' : phase === 'unavailable' ? 'bg-red-400' : 'bg-white/35';

  const containerStyle = height ? { height } : undefined;

  return (
    <div
      style={containerStyle}
      className={clsx(
        'relative flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-ink-900 text-white shadow-monitor',
        className,
      )}
    >
      {/* ------------------------------------------------------------ header */}
      <div className="flex shrink-0 items-center gap-2.5 border-b border-white/5 px-4 py-3">
        <span className="relative grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-brand-500 to-neon-violet">
          <Sparkles className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate font-display text-sm font-semibold">{header}</p>
          <p className="truncate text-[12px] text-white/45">{role}</p>
        </div>
        <span
          role="status"
          className="flex items-center gap-1.5 rounded-full bg-white/5 px-2.5 py-1 text-[11px] text-white/60"
        >
          <span className={clsx('h-1.5 w-1.5 rounded-full', dotColor, busy || phase === 'speaking' ? 'animate-blink' : '')} />
          {PHASE_LABEL[phase]}
        </span>
        {!compact && (
          <button
            type="button"
            onClick={reset}
            aria-label="Clear the conversation"
            title="Clear the conversation"
            className="grid h-9 w-9 place-items-center rounded-md text-white/45 transition-[background-color,color] duration-140 hover:bg-white/10 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* ------------------------------------------------------------- stage */}
      <div className="relative min-h-[188px] flex-[1.15] shrink-0">
        <div ref={stageRef} className="stage grain absolute inset-0 w-full" />
        {/* one soft bloom per answer, so "it is talking to you" needs no legend */}
        <span
          key={speakSeq}
          aria-hidden
          className={clsx('bloom', phase === 'speaking' && 'is-on')}
          style={{ background: 'radial-gradient(circle at 50% 42%, rgba(142,180,255,.30), transparent 62%)' }}
        />
        {noWebGL && (
          <div className="absolute inset-0 grid place-items-center bg-ink-900/90 px-6 text-center">
            <div>
              <WifiOff className="mx-auto h-5 w-5 text-white/40" />
              <p className="mt-2 text-xs text-white/60">
                WebGL is unavailable here, so the 3D body cannot render. The agent still answers below.
              </p>
            </div>
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-wrap items-end justify-between gap-2">
          <span className="flex flex-col gap-1.5">
            <span className="osd w-fit rounded bg-black/50 px-2 py-1 text-white/60 backdrop-blur">
              rendered in your browser
            </span>
            {answerSource !== 'model' && (
              <span className="osd w-fit rounded bg-amber-400/20 px-2 py-1 text-amber-200">
                {answerSource === 'stub' ? 'stub replies' : 'offline notes'}
              </span>
            )}
            {morphInfo && (
              <span className="osd max-w-[220px] rounded bg-black/50 px-2 py-1 text-white/55 backdrop-blur">
                {morphInfo}
              </span>
            )}
          </span>
          {turns.length === 0 && (
            <button
              type="button"
              onClick={greet}
              className="pointer-events-auto ml-auto shrink-0 rounded-full border border-white/15 bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white backdrop-blur transition-[background-color,transform] duration-140 ease-soft hover:bg-white/20 active:scale-95"
            >
              Say hello
            </button>
          )}
        </div>
      </div>

      {/* -------------------------------------------------------- transcript */}
      <div
        ref={scrollRef}
        role="log"
        aria-live="polite"
        aria-label="Conversation"
        className="scrollbar-dark min-h-0 flex-1 space-y-2.5 overflow-y-auto px-4 py-3.5"
      >
        {turns.length === 0 && (
          <div className="h-full space-y-3">
            <p className="text-xs leading-relaxed text-white/45">
              {persona?.tagline || 'A talking agent whose body renders on your device and whose voice is your operating system’s.'}
            </p>
            {(persona?.starters?.length ?? 0) > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {persona!.starters.slice(0, 3).map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => void send(starter)}
                    className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-left text-[11px] text-white/70 transition-[background-color,border-color,color] duration-140 active:bg-white/10 hover:border-brand-400/50 hover:text-white"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {turns.map((turn, index) => (
          <div
            key={`${index}-${turn.text.slice(0, 8)}`}
            className={clsx('flex', turn.role === 'user' ? 'justify-end' : 'justify-start')}
          >
            <p
              className={clsx(
                'max-w-[86%] rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed animate-rise',
                turn.role === 'user'
                  ? 'rounded-br-md bg-brand-500 text-white'
                  : 'rounded-bl-md border border-white/10 bg-white/[0.06] text-white/90',
              )}
            >
              {turn.text}
            </p>
          </div>
        ))}
        {suggest.length > 0 && phase !== 'thinking' && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {suggest.slice(0, 3).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => void send(option)}
                className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] text-white/70 transition-[border-color,color] duration-140 hover:border-brand-400/50 hover:text-white"
              >
                {option}
              </button>
            ))}
          </div>
        )}
        {interim && (
          <div className="flex justify-end">
            <p className="max-w-[86%] rounded-2xl rounded-br-md border border-dashed border-neon-lime/40 bg-neon-lime/10 px-3.5 py-2 text-[13px] italic text-neon-lime/90">
              {interim}
            </p>
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-[12px] leading-relaxed text-red-200">
            {/* the backend sends one plain sentence plus technical lines; the
                sentence belongs in the panel, the rest stays available */}
            {error.split('\n')[0]}
            {error.includes('\n') && (
              <details className="mt-1.5">
                <summary className="cursor-pointer text-[11px] text-red-200/60">Provider detail</summary>
                <p className="osd mt-1 whitespace-pre-line text-[10.5px] leading-relaxed text-red-200/60">
                  {error.split('\n').slice(1).join('\n').trim()}
                </p>
              </details>
            )}
          </div>
        )}
        {stubNote && (
          <p className="rounded-xl border border-amber-300/25 bg-amber-400/10 px-3 py-2 text-[11px] leading-relaxed text-amber-100/90">
            {stubNote}
          </p>
        )}
        {voiceNote && (
          <p className="rounded-xl border border-amber-300/25 bg-amber-400/10 px-3 py-2 text-[11px] leading-relaxed text-amber-100/90">
            {voiceNote}
          </p>
        )}
      </div>

      {/* ------------------------------------------------------------ composer */}
      <div className="shrink-0 border-t border-white/5 p-3">
        {personas && personas.length > 1 && !compact && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {personas.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => onPersonaChange?.(option.id)}
                className={clsx(
                  'rounded-full border px-2.5 py-1 text-[10px] font-medium transition',
                  option.id === persona?.id
                    ? 'border-brand-400/60 bg-brand-500/20 text-white'
                    : 'border-white/10 text-white/45 hover:border-white/25 hover:text-white/80',
                )}
              >
                {option.name}
              </button>
            ))}
          </div>
        )}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send(draft);
          }}
          className="flex items-center gap-2"
        >
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={hasSTT ? 'Ask, or tap the mic…' : 'Type your question…'}
            maxLength={700}
            className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/[0.05] px-3.5 py-2.5 text-sm text-white placeholder:text-white/30 focus:border-brand-400/70 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
          />
          <button
            type="button"
            onClick={toggleMic}
            disabled={!hasSTT}
            aria-label={hasSTT ? 'Listen with the microphone' : 'Speech recognition is unavailable in this browser'}
            title={hasSTT ? 'Listen with the microphone' : 'This browser has no speech recognition'}
            className={clsx(
              'grid h-11 w-11 shrink-0 place-items-center rounded-xl border transition-[transform,background-color,border-color,color] duration-140 ease-soft active:scale-95',
              micRef.current
                ? 'border-neon-lime/60 bg-neon-lime/20 text-neon-lime'
                : hasSTT
                  ? 'border-white/10 bg-white/5 text-white/70 hover:border-white/25 hover:text-white'
                  : 'cursor-not-allowed border-white/5 bg-white/[0.02] text-white/20',
            )}
          >
            <IconSwap
              active={!hasSTT}
              off={<Mic className="h-[18px] w-[18px]" />}
              on={<MicOff className="h-[18px] w-[18px]" />}
            />
          </button>
          <button
            type="submit"
            disabled={!draft.trim() || busy}
            className={clsx(
              'grid h-11 w-11 shrink-0 place-items-center rounded-xl transition-[transform,background-color] duration-140 ease-soft active:scale-95',
              draft.trim() && !busy
                ? 'bg-brand-500 text-white hover:bg-brand-400'
                : 'bg-white/5 text-white/25',
            )}
          >
            {busy ? <Sparkles className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </form>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-0.5 text-[11px] text-white/35">
          <span className="flex items-center gap-1.5">
            <Check className="h-3.5 w-3.5 text-emerald-400/70" /> no api key, no card
            {remaining !== null && <span className="osd text-white/30">· {remaining} left/min</span>}
          </span>
          <button
            type="button"
            onClick={() => setMuted((mutedNow) => !mutedNow)}
            aria-pressed={muted}
            className={clsx(
              'flex items-center gap-1.5 rounded-full px-2.5 py-1 transition-[background-color,color] duration-140',
              muted ? 'bg-white/5 text-white/45 hover:text-white/85' : 'text-white/55 hover:bg-white/5 hover:text-white',
            )}
          >
            <IconSwap
              active={muted}
              off={<Volume2 className="h-3.5 w-3.5" />}
              on={<VolumeX className="h-3.5 w-3.5" />}
            />
            {muted ? 'Voice off' : 'Voice on'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default AgentWidget;
