/**
 * Voice I/O for the 3D agent — free by construction.
 *
 * Both directions use what the browser already has:
 *   • speak  → `speechSynthesis` (every current desktop and mobile browser,
 *     usually fully offline, nothing leaves the device)
 *   • listen → `SpeechRecognition` (Chrome/Edge/Safari send the audio to the
 *     browser vendor's service; Firefox support is still uneven, so the widget
 *     always keeps a text box beside the mic button)
 *
 * No keys, no per-character billing. The trade-off is honest and shown in the
 * UI: the voices are your operating system's, not studio-grade.
 */

export interface VoiceInfo {
  name: string;
  lang: string;
  localService: boolean;
  isDefault: boolean;
}

export interface SpeakOptions {
  lang?: string;
  rate?: number;
  pitch?: number;
  voiceName?: string;
  onBoundary?: (charIndex: number) => void;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

export const ttsSupported = (): boolean =>
  typeof window !== 'undefined' && 'speechSynthesis' in window;

export const sttSupported = (): boolean => {
  if (typeof window === 'undefined') return false;
  return Boolean((window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition ||
    (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition);
};

export function listVoices(langPrefix = ''): VoiceInfo[] {
  if (!ttsSupported()) return [];
  const voices = window.speechSynthesis.getVoices() || [];
  return voices
    .filter((v) => !langPrefix || v.lang.toLowerCase().startsWith(langPrefix.toLowerCase()))
    .map((v) => ({ name: v.name, lang: v.lang, localService: v.localService, isDefault: v.default }));
}

/** Voices load asynchronously in Chrome; resolve once we have some. */
export function waitForVoices(timeoutMs = 1500): Promise<void> {
  return new Promise((resolve) => {
    if (!ttsSupported()) return resolve();
    if ((window.speechSynthesis.getVoices() || []).length) return resolve();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    window.speechSynthesis.addEventListener?.('voiceschanged', finish, { once: true });
    window.setTimeout(finish, timeoutMs);
  });
}

/** Pick the least robotic-sounding voice for a language, preferring local ones. */
export function pickVoice(lang: string, preferredName?: string): SpeechSynthesisVoice | null {
  if (!ttsSupported()) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (!voices.length) return null;
  if (preferredName) {
    const exact = voices.find((v) => v.name === preferredName);
    if (exact) return exact;
  }
  const base = lang.toLowerCase().split('-')[0];
  const sameLang = voices.filter((v) => v.lang.toLowerCase() === lang.toLowerCase());
  const sameBase = voices.filter((v) => v.lang.toLowerCase().startsWith(base));
  const premium = (list: SpeechSynthesisVoice[]) =>
    list.find((v) => /premium|enhanced|natural|neural|siri/i.test(v.name)) || list[0];
  return premium(sameLang) || premium(sameBase) || voices[0];
}

let currentUtterance: SpeechSynthesisUtterance | null = null;

/**
 * Speak `text`. Returns a `stop` handle. Chrome pauses long utterances after
 * ~15 seconds, so we keep one utterance alive and nudge the engine every 9s.
 */
export function speak(text: string, options: SpeakOptions = {}): { stop: () => void } {
  if (!ttsSupported() || !text.trim()) {
    options.onEnd?.();
    return { stop: () => {} };
  }

  const synth = window.speechSynthesis;
  try {
    synth.cancel();
  } catch {
    /* ignore */
  }

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = options.lang || 'en-US';
  utterance.rate = clamp(options.rate ?? 1, 0.5, 2);
  utterance.pitch = clamp(options.pitch ?? 1, 0, 2);
  const voice = pickVoice(utterance.lang, options.voiceName);
  if (voice) utterance.voice = voice;

  utterance.onstart = () => options.onStart?.();
  utterance.onboundary = (event) => options.onBoundary?.(event.charIndex ?? 0);
  utterance.onend = () => {
    window.clearInterval(keepAlive);
    if (currentUtterance === utterance) currentUtterance = null;
    options.onEnd?.();
  };
  utterance.onerror = (event) => {
    window.clearInterval(keepAlive);
    if (currentUtterance === utterance) currentUtterance = null;
    // 'canceled'/'interrupted' are us stopping it - not an error worth showing.
    if (event.error === 'canceled' || event.error === 'interrupted') options.onEnd?.();
    else options.onError?.(`Speech synthesis failed (${event.error})`);
  };

  currentUtterance = utterance;
  const keepAlive = window.setInterval(() => {
    if (!synth.speaking) {
      window.clearInterval(keepAlive);
      return;
    }
    try {
      synth.pause();
      synth.resume();
    } catch {
      /* some engines reject this; harmless */
    }
  }, 9000);

  // Give cancel() a tick to settle before queuing, avoiding a swallowed start.
  window.setTimeout(() => {
    try {
      synth.speak(utterance);
    } catch (err) {
      window.clearInterval(keepAlive);
      options.onError?.(`Speech synthesis unavailable: ${(err as Error).message}`);
    }
  }, 60);

  return {
    stop: () => {
      window.clearInterval(keepAlive);
      try {
        synth.cancel();
      } catch {
        /* ignore */
      }
    },
  };
}

export function stopSpeaking() {
  if (!ttsSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    /* ignore */
  }
  currentUtterance = null;
}

/* ------------------------------------------------------------------ STT */

export interface ListenHandle {
  stop: () => void;
}

export interface ListenCallbacks {
  onInterim?: (text: string) => void;
  onFinal?: (text: string) => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
  onStart?: () => void;
}

/**
 * One-shot dictation. `speechRecognition` needs HTTPS and a user gesture; if
 * either is missing we report a precise reason so the widget can fall back to
 * the keyboard instead of appearing broken.
 */
export function listen(lang = 'en-US', callbacks: ListenCallbacks = {}): ListenHandle {
  const Ctor =
    (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ||
    (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;

  if (!Ctor) {
    callbacks.onError?.('This browser has no speech recognition. Type your question instead.');
    return { stop: () => {} };
  }

  let stopped = false;
  const recognition = new Ctor();
  recognition.lang = lang;
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;
  // Ask for on-device recognition where the browser offers it (Chrome 139+).
  try {
    (recognition as unknown as { processLocally?: boolean }).processLocally = true;
  } catch {
    /* not supported everywhere */
  }

  recognition.onstart = () => callbacks.onStart?.();
  recognition.onresult = (event: SpeechResultEvent) => {
    let interim = '';
    let final = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      const transcript = result[0]?.transcript ?? '';
      if (result.isFinal) final += transcript;
      else interim += transcript;
    }
    if (interim) callbacks.onInterim?.(interim.trim());
    if (final.trim()) callbacks.onFinal?.(final.trim());
  };
  recognition.onerror = (event: SpeechErrorEvent) => {
    if (stopped) return;
    const reasons: Record<string, string> = {
      'not-allowed': 'Microphone permission was blocked — type your question instead.',
      'service-not-allowed': 'The browser blocked its speech service — type your question instead.',
      'no-speech': 'I did not catch anything. Try again or type it.',
      'audio-capture': 'No microphone found.',
      network: 'The browser speech service is unreachable — type your question instead.',
    };
    callbacks.onError?.(reasons[event.error] || `Speech recognition error: ${event.error}`);
  };
  recognition.onend = () => {
    if (!stopped) callbacks.onEnd?.();
  };

  try {
    recognition.start();
  } catch (err) {
    callbacks.onError?.(`Could not start listening: ${(err as Error).message}`);
  }

  return {
    stop: () => {
      stopped = true;
      try {
        recognition.stop();
      } catch {
        /* ignore */
      }
      callbacks.onEnd?.();
    },
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/* Minimal structural types — the DOM lib does not ship SpeechRecognition. */
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: SpeechErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
interface SpeechAlternative { transcript: string; confidence: number }
interface SpeechResult { 0: SpeechAlternative; isFinal: boolean; length: number }
interface SpeechResultEvent { resultIndex: number; results: { length: number; [i: number]: SpeechResult } }
interface SpeechErrorEvent { error: string }
