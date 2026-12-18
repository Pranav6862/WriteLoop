/**
 * Text -> face. SpeechSynthesis gives us no phonemes, so this builds a viseme
 * timeline from the characters and then re-syncs it to the browser's real word
 * `boundary` events as they fire. Result: mouth movement that tracks the actual
 * voice on Chrome, Edge, Safari and Firefox rather than a fixed guess.
 *
 * The maths is deliberately simple and inspectable:
 *   ~12.6 characters/second at rate 1.0 (≈160 words/minute),
 *   +120ms at commas, +260ms at full stops, +180ms on question marks.
 */

export type Viseme = 'AA' | 'E' | 'I' | 'O' | 'U' | 'M' | 'F' | 'L' | 'W' | 'Q';

interface VisemeShape {
  jawOpen: number;
  mouthWidth: number;
  mouthPucker: number;
}

const SHAPES: Record<Viseme, VisemeShape> = {
  AA: { jawOpen: 0.88, mouthWidth: 0.72, mouthPucker: 0.05 },
  E: { jawOpen: 0.5, mouthWidth: 0.88, mouthPucker: 0.04 },
  I: { jawOpen: 0.32, mouthWidth: 0.96, mouthPucker: 0.02 },
  O: { jawOpen: 0.66, mouthWidth: 0.34, mouthPucker: 0.55 },
  U: { jawOpen: 0.36, mouthWidth: 0.22, mouthPucker: 0.86 },
  M: { jawOpen: 0.05, mouthWidth: 0.5, mouthPucker: 0.16 },
  F: { jawOpen: 0.2, mouthWidth: 0.46, mouthPucker: 0.1 },
  L: { jawOpen: 0.4, mouthWidth: 0.6, mouthPucker: 0.06 },
  W: { jawOpen: 0.28, mouthWidth: 0.24, mouthPucker: 0.8 },
  Q: { jawOpen: 0.06, mouthWidth: 0.5, mouthPucker: 0.12 },
};

const VOWEL_MAP: Record<string, Viseme> = {
  a: 'AA', e: 'E', i: 'I', o: 'O', u: 'U', y: 'E', à: 'AA', á: 'AA', ä: 'E',
  é: 'E', è: 'E', í: 'I', ì: 'I', ó: 'O', ö: 'U', ú: 'U', ü: 'U', ñ: 'L',
};

const CONSONANT_MAP: Record<string, Viseme> = {
  b: 'M', p: 'M', m: 'M',
  f: 'F', v: 'F',
  w: 'W', q: 'W',
  l: 'L', r: 'L', t: 'L', d: 'L', n: 'L', s: 'L', z: 'L', c: 'L', k: 'L', g: 'L', j: 'L',
  h: 'E', x: 'L',
};

const PAUSE_AFTER: Record<string, number> = { ',': 120, ';': 150, ':': 150, '.': 260, '!': 240, '?': 200, '—': 180, '-': 90 };

const BASE_CHARS_PER_SECOND = 12.6;

export interface VisemeStep {
  viseme: Viseme;
  start: number; // ms from speech start
  dur: number;   // ms
  char: string;
  offset: number; // index of this character in the source string
}

export function visemeFor(char: string): Viseme {
  const ch = char.toLowerCase();
  if (VOWEL_MAP[ch]) return VOWEL_MAP[ch];
  if (CONSONANT_MAP[ch]) return CONSONANT_MAP[ch];
  return 'Q';
}

/** Build a full timeline for a spoken string. */
export function planVisemes(text: string, rate = 1, startAt = 0): VisemeStep[] {
  const cps = BASE_CHARS_PER_SECOND * Math.max(0.5, rate);
  const steps: VisemeStep[] = [];
  let cursor = startAt;

  for (let offset = 0; offset < text.length; offset += 1) {
    const char = text[offset];
    if (/\s/.test(char)) {
      cursor += 18 / rate;
      continue;
    }
    const dur = Math.max(45, (1000 / cps) * (VOWEL_MAP[char.toLowerCase()] ? 1.35 : 1));
    steps.push({ viseme: visemeFor(char), start: cursor, dur, char, offset });
    cursor += dur;
    const pause = PAUSE_AFTER[char];
    if (pause) cursor += pause / Math.max(0.6, rate);
  }
  return steps;
}

export interface DriverOutput {
  jawOpen: number;
  mouthWidth: number;
  mouthPucker: number;
  energy: number;
  /** true on the frame where a new word starts - the caller can add a nod. */
  wordEdge: boolean;
}

/**
 * Live driver: `advance()` returns the face pose for the current frame.
 * Call `resync(charIndex)` from the utterance `onboundary` handler so drift
 * between the estimate and the actual voice never accumulates.
 */
export class SpeechLipsync {
  private steps: VisemeStep[] = [];
  private elapsed = 0;
  private speaking = false;
  private lastIndex = -1;
  private smooth: VisemeShape = { ...SHAPES.Q };

  constructor(private rate = 1, private coarticulation = 0.35) {}

  start(text: string) {
    this.steps = planVisemes(text, this.rate);
    this.elapsed = 0;
    this.lastIndex = -1;
    this.speaking = true;
  }

  stop() {
    this.speaking = false;
    this.steps = [];
  }

  isSpeaking() {
    return this.speaking;
  }

  /**
   * Re-anchor the timeline at the character the browser just started saying.
   * `SpeechSynthesisUtterment.onboundary` reports a charIndex; shifting every
   * step so that character lands on the current clock position cancels drift
   * between our estimate and this machine's real speaking speed.
   */
  resync(charIndex: number) {
    if (!this.speaking || !this.steps.length || charIndex < 0) return;
    let target = this.steps[0];
    for (const step of this.steps) {
      if (step.offset <= charIndex) target = step;
      else break;
    }
    const drift = this.elapsed - target.start;
    for (const step of this.steps) step.start -= drift;
  }

  advance(dtMs: number): DriverOutput {
    this.elapsed += dtMs;
    let goal: VisemeShape = { ...SHAPES.Q };
    let wordEdge = false;

    if (this.speaking && this.steps.length) {
      const active = this.steps.filter((s) => this.elapsed >= s.start && this.elapsed <= s.start + s.dur);
      const next = this.steps.find((s) => s.start > this.elapsed);
      const primary = active[active.length - 1] || (next ? this.steps[Math.max(0, this.steps.indexOf(next) - 1)] : undefined);

      if (primary) {
        goal = { ...SHAPES[primary.viseme] };
        // co-articulation: blend the previous shape in so it never snaps
        if (this.lastIndex >= 0 && this.lastIndex !== this.steps.indexOf(primary)) {
          const prev = SHAPES[this.steps[this.lastIndex].viseme];
          goal = {
            jawOpen: goal.jawOpen * (1 - this.coarticulation) + prev.jawOpen * this.coarticulation,
            mouthWidth: goal.mouthWidth * (1 - this.coarticulation) + prev.mouthWidth * this.coarticulation,
            mouthPucker: goal.mouthPucker * (1 - this.coarticulation) + prev.mouthPucker * this.coarticulation,
          };
        }
        if (this.lastIndex !== this.steps.indexOf(primary)) {
          this.lastIndex = this.steps.indexOf(primary);
          const isVowel = 'aeiouy'.includes((primary.char || '').toLowerCase());
          wordEdge = isVowel && goal.jawOpen > 0.4;
        }
        if (this.elapsed > this.steps[this.steps.length - 1].start + this.steps[this.steps.length - 1].dur + 400) {
          this.speaking = false;
        }
      } else {
        goal = { ...SHAPES.Q };
      }
    }

    // attack/release smoothing toward the goal shape
    const k = 1 - Math.pow(0.001, dtMs / 1000);
    this.smooth.jawOpen = lerpN(this.smooth.jawOpen, goal.jawOpen, k);
    this.smooth.mouthWidth = lerpN(this.smooth.mouthWidth, goal.mouthWidth, k);
    this.smooth.mouthPucker = lerpN(this.smooth.mouthPucker, goal.mouthPucker, k);

    const activity = this.speaking ? 0.75 : 0.12;
    return {
      jawOpen: this.smooth.jawOpen,
      mouthWidth: this.smooth.mouthWidth,
      mouthPucker: this.smooth.mouthPucker,
      energy: lerpN(0, activity, this.speaking ? Math.min(1, this.smooth.jawOpen + 0.4) : 0.25),
      wordEdge,
    };
  }
}

const lerpN = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Alternative input: drive the jaw from real audio (an AnalyserNode), for when
 * a clip/TTS track exists instead of browser speech.
 */
export class AudioLevelLipsync {
  private data: Uint8Array;
  private prev = 0;
  private smooth = 0;

  constructor(private analyser: AnalyserNode) {
    this.data = new Uint8Array(analyser.fftSize);
  }

  advance(dtMs: number): DriverOutput {
    this.analyser.getByteTimeDomainData(this.data as unknown as Uint8Array<ArrayBuffer>);
    let sum = 0;
    for (let i = 0; i < this.data.length; i += 1) {
      const v = (this.data[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / this.data.length);
    const delta = Math.abs(rms - this.prev);
    this.prev = rms;
    this.smooth = lerpN(this.smooth, rms, 1 - Math.pow(0.0005, dtMs / 1000));
    return {
      jawOpen: Math.min(1, this.smooth * 6 + delta * 10),
      mouthWidth: 0.5 + this.smooth * 2.5,
      mouthPucker: 0.15,
      energy: Math.min(1, this.smooth * 8),
      wordEdge: delta > 0.05,
    };
  }
}

/** Non-verbal "thinking" face used while waiting on the model. */
export const thinkingFrame = (t: number) => ({
  jawOpen: 0.02,
  mouthWidth: 0.5 + Math.sin(t * 2) * 0.04,
  mouthPucker: 0.1,
  mouthCurve: 0.05,
  browRaise: 0.35 + Math.sin(t * 1.3) * 0.1,
  browAngle: 0.25,
  gazeX: Math.sin(t * 0.7) * 0.3,
  gazeY: -0.25,
  headRoll: Math.sin(t * 0.5) * 0.05,
  energy: 0.18,
});
