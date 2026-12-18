import { Link } from 'react-router-dom';
import {
  Aperture,
  ArrowRight,
  Camera,
  Check,
  ChevronDown,
  Clapperboard,
  Clock,
  Cpu,
  Download,
  Film,
  ExternalLink,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Menu,
  Music4,
  Play,
  Sparkles,
  Video,
  Volume2,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import AgentShowcase from '../components/AgentShowcase';
import {
  Counter,
  Marquee,
  Reveal,
  useActiveSection,
  useAutoReveal,
  useCycle,
  useParallax,
  useScrollState,
} from '../components/Motion';

/* -------------------------------------------------------------------------- */
/*  Copy and numbers below were checked on 2026-12-13 against:                */
/*   - huggingface.co/docs/hub/en/spaces-zerogpu (quota tiers)               */
/*   - the two Spaces' own app.py (durations, fps, resolution caps)          */
/*   - higgsfield.ai pricing page + three independent Dec-2026 price trackers */
/*  If a number changes upstream, change it here - do not round it prettier.  */
/* -------------------------------------------------------------------------- */

const ENGINES = [
  {
    id: 'ltx-2',
    name: 'LTX-2 (fast)',
    maker: 'Lightricks',
    space: 'Lightricks/ltx-2-distilled',
    emoji: '🎥💨',
    tagline: 'Text or image → video with native audio',
    specs: [
      ['Clip length', '1–10 s per render'],
      ['Frame rate', '24 fps'],
      ['Audio', 'Yes - generated with the picture'],
      ['Runs on', 'Hugging Face ZeroGPU'],
      ['Weights', 'LTX-2 19B, distilled LoRA, fp8'],
    ],
    best: 'Social spots that need sound, text-to-video from nothing, product reveals.',
    tone: 'from-violet-500/25 via-indigo-500/10 to-transparent',
  },
  {
    id: 'wan-2.2',
    name: 'Wan 2.2 14B (fast)',
    maker: 'Alibaba Wan-AI',
    space: 'zerogpu-aoti/wan2-2-fp8da-aoti-faster',
    emoji: '🎞️',
    tagline: 'Animate a still you already have',
    specs: [
      ['Clip length', 'up to 5 s per render'],
      ['Frame rate', '16 fps'],
      ['Audio', 'Silent'],
      ['Resolution', '≤ 832 px, follows your frame'],
      ['Weights', 'Wan2.2-I2V-A14B, fp8 + AoT, Lightning LoRA 4–12 steps'],
    ],
    best: 'Photoreal motion from a hero photo, identity-locked shots, cinematic b-roll.',
    tone: 'from-cyan-400/25 via-sky-500/10 to-transparent',
  },
];

const MOVE_GROUPS: { group: string; blurb: string; moves: string[] }[] = [
  { group: 'Approach', blurb: 'Get closer on purpose', moves: ['Slow Push In', 'Dolly In', 'Crash Zoom In'] },
  { group: 'Reveal', blurb: 'Change what the frame means', moves: ['Pull Out Reveal', 'Dolly Zoom (Vertigo)', 'Aerial Reveal'] },
  { group: 'Orbit', blurb: 'Show the subject in the round', moves: ['360 Orbit', 'Arc Left', 'Arc Right', 'Bullet Time'] },
  { group: 'Travel', blurb: 'Move through the space', moves: ['Tracking Follow', 'Lead Track', 'Steadicam One-Take', 'Whip Pan'] },
  { group: 'Aerial', blurb: 'Scale and geography', moves: ['FPV Drone Pass', 'Crane Up', 'Overhead Top-Down'] },
  { group: 'Hold', blurb: 'Let the frame breathe', moves: ['Locked-Off Tripod', 'Handheld', 'Rack Focus'] },
  { group: 'Time', blurb: 'Compress or stretch it', moves: ['Slow Motion', 'Hyperlapse'] },
  { group: 'Specialty', blurb: 'Signature tricks', moves: ['Snorricam', 'Eyes In (POV)', 'Dutch Angle Drift'] },
];

const LOOKS = [
  'Cinematic Film (Kodak 250)', 'Blockbuster Teal & Orange', 'Neon Night', 'Natural Documentary',
  'High-Key Commercial', 'Golden Hour', 'Hard-Light Noir', 'Analog / Super-8', 'Clean 3D Render', 'Anime / Cel-Shaded',
];

const QUOTA = [
  { tier: 'No Hugging Face account', minutes: 2, note: 'what you get right now, anonymously' },
  { tier: 'Free Hugging Face account', minutes: 5, note: 'sign up once, put the token on the server' },
  { tier: 'Hugging Face PRO', minutes: 40, note: '$9/mo to HF, plus $1 per 10 extra GPU-min' },
];

const COMPARISON: { label: string; us: string; them: string; verdict?: 'us' | 'them' | 'tie' }[] = [
  { label: 'Price to make your first clip', us: '$0', them: '$0 tier, but 0 video credits on it', verdict: 'us' },
  { label: 'Price to make clips regularly', us: '$0 (open models on free shared GPUs)', them: '$19/mo Starter = 270 credits · $59/mo Plus = 1,200', verdict: 'us' },
  { label: 'Cost of one 5 s clip', us: '$0 — you spend GPU-minutes, not credits', them: '≈$0.37 (Wan 3.0 720p) → $1.72 (Seedance 2.5 720p) → $3.93 (1080p), on Plus', verdict: 'us' },
  { label: 'Clips per day on the free tier', us: '≈1 LTX-2 clip, or several short Wan 2.2 clips (5 GPU-min/day)', them: 'a few demo generations, no credit pool', verdict: 'tie' },
  { label: 'Who owns the render', us: 'You can duplicate the Space or run the weights on your own GPU/Colab', them: 'Their cluster, their model list', verdict: 'us' },
  { label: 'Camera direction', us: '25 named moves + 10 looks + 7 lenses, applied through the prompt', them: '~70 camera presets inside a 250+ preset library, plus its own trained DoP motion models', verdict: 'them' },
  { label: 'Longest single take', us: '10 s (LTX-2), 5 s (Wan 2.2)', them: 'up to 30 s (Seedance 2.5), plus multi-shot Cinema Studio', verdict: 'them' },
  { label: 'Native audio', us: 'Yes on LTX-2', them: 'Yes on Seedance 2.5 / Veo, paid', verdict: 'tie' },
  { label: 'Character consistency', us: 'Identity-lock prompting + your own reference frame', them: 'Soul ID trained from 20+ photos', verdict: 'them' },
  { label: 'Upscale / 4K', us: 'Not built in yet', them: 'Yes (credit priced)', verdict: 'them' },
  { label: 'Commercial use', us: ' governed by the open model licence (Wan 2.2 = Apache-2.0)', them: 'included from the $19 Starter tier', verdict: 'tie' },
  { label: 'Source code', us: 'Public repo — read how your clip is made', them: 'Closed', verdict: 'us' },
];

const STEPS = [
  {
    icon: Wand2,
    title: 'Describe the shot, not the parameters',
    body: 'One line about what happens. WriteLoop\'s Director layer turns it into the long, motion-first prompt these models were actually trained on — subject, camera path, lens, grade, physics, sound.',
  },
  {
    icon: Clapperboard,
    title: 'Pick a camera move and a look',
    body: 'Crash zoom or 360 orbit. Kodak 250 or neon night. Vertical for Reels, 2.39:1 for the trailer. The studio clamps your duration to what each engine can render inside the free quota.',
  },
  {
    icon: Cpu,
    title: 'It renders on a free GPU, not a paid API',
    body: 'The job is submitted over the public Gradio API of a Hugging Face ZeroGPU Space running open weights. You watch queue → GPU → download, and get honest errors when the pool is saturated.',
  },
  {
    icon: Download,
    title: 'Take the MP4 and go',
    body: 'The finished clip is copied off the Space into your library so it is still there tomorrow. Download, post it, or re-render the same brief with a different move.',
  },
];

const FAQS = [
  {
    q: 'Is this actually free, or a trial?',
    a: 'Free — there is no billing system and no credit balance in the product. What is finite is the GPU: Hugging Face gives away ZeroGPU time on public Spaces (2 GPU-minutes a day anonymously, 5 with a free account, 40 with PRO). One 6-second LTX-2 clip asks that Space for up to 300 seconds of GPU, so a free account realistically renders about one LTX-2 clip a day, or several short Wan 2.2 clips. The studio shows you the estimated GPU cost before you press generate.',
  },
  {
    q: 'Why did my clip queue, or fail with a quota message?',
    a: 'Public Spaces are shared infrastructure. Your job sits behind other people\'s jobs, and when your daily ZeroGPU allowance is spent the Space says no until it resets — 24 hours after your first GPU use, not at midnight. That failure is reported to you verbatim instead of being papered over with a fake preview. If you need throughput, duplicate the Space to your own hardware or point WriteLoop at a free Colab instance.',
  },
  {
    q: 'How is that different from just using a Hugging Face Space myself?',
    a: 'The Space gives you a text box, a seed slider, and a prayer. WriteLoop gives you a shot vocabulary (named camera moves, looks, lenses, aspect ratios, pacing), automatic prompt construction tuned per engine, hard limits so you do not burn a day of quota on one over-long request, a job queue with queue/GPU/download phases, a library that keeps the MP4 after the Space forgets it, and per-account history of what each render cost.',
  },
  {
    q: 'Can I use the clips commercially?',
    a: 'WriteLoop claims no rights over your output and adds no watermark. What governs you is the model licence behind the pixels: Wan 2.2 ships under Apache-2.0, LTX-2 under Lightricks\' open-weights licence, and the Space you call is run by a third party. Read the licence for the model you rendered with before you sell the result.',
  },
  {
    q: 'What about the writing stuff — emails, scripts, captions?',
    a: 'Still there, but it is a side feature now. The Writer tab generates scripts, shot lists, hooks, launch emails, product copy and captions through a free hosted-chat path (g4f) with an OpenAI fallback if you configure a key. It is useful for turning a clip into a post; it is not the product.',
  },
  {
    q: 'Where do my uploads go?',
    a: 'The first frame you upload for image-to-video is stored on the WriteLoop server and forwarded to the Hugging Face Space to be animated. Do not upload anything you would not hand to a third-party demo — the Space is operated by its maintainer, and prompt/image retention is theirs, not ours.',
  },
];

const Eyebrow = ({ children }: { children: React.ReactNode }) => (
  <span className="inline-flex items-center gap-2 rounded-full hairline glass px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-brand-200">
    {children}
  </span>
);

const ShotCard = ({
  move, look, ratio, delay = 0, glyph,
}: { move: string; look: string; ratio: string; delay?: number; glyph: string }) => {
  /**
   * Uniform card height. The earlier version let each card keep its real
   * aspect ratio inside a stretched grid row, so a 16:9 tile left a black void
   * under it and the captions sat at four different heights — it read as a
   * broken layout. The ratio is now shown honestly as a framing guide *inside*
   * one consistent frame, which is also what the studio shows you.
   */
  const frame =
    ratio === '9:16' ? 'h-[74%] w-[42%]'
    : ratio === '1:1' ? 'h-[74%] w-[74%]'
    : ratio === '2.39:1' ? 'h-[36%] w-[92%]'
    : 'h-[56%] w-[88%]';
  return (
    <Reveal
      as="article"
      delay={delay}
      variant="scale"
      className="group sheen relative overflow-hidden rounded-2xl hairline bg-ink-850"
    >
      <div className="relative h-[260px] overflow-hidden sm:h-[300px]">
        <div
          className="absolute inset-0 animate-kenburns bg-[radial-gradient(circle_at_30%_20%,rgba(139,92,246,0.55),transparent_55%),radial-gradient(circle_at_75%_70%,rgba(34,211,238,0.45),transparent_55%),linear-gradient(140deg,#0b0b12,#161622)] transition-transform duration-700 group-hover:scale-[1.06]"
          style={{ animationDelay: `${delay}ms` }}
        />
        <div className="absolute inset-0 grain" />
        {/* framing guide = the aspect you would actually render */}
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className={`${frame} rounded-md border border-dashed border-white/20 transition-all duration-700 group-hover:border-brand-200/50`} />
        </div>
        <div className="absolute left-0 right-0 top-0 h-14 bg-gradient-to-b from-black/70 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent p-3">
          <p className="text-[11px] font-mono uppercase tracking-widest text-white/60">{look}</p>
          <p className="text-sm font-semibold text-white">{move}</p>
        </div>
        <span className="absolute right-3 top-3 rounded-md bg-black/55 px-2 py-1 font-mono text-[10px] text-white/75">{ratio}</span>
        <span className="float-slow absolute left-3 top-3 text-lg opacity-80" style={{ animationDelay: `${delay}ms` }}>{glyph}</span>
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-300 group-hover:opacity-100">
          <span className="flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-white backdrop-blur">
            <Play className="w-3.5 h-3.5" /> preview frame
          </span>
        </div>
        {/* hover light sweep */}
        <span className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 -skew-x-12 bg-gradient-to-r from-transparent via-white/12 to-transparent opacity-0 transition-all duration-700 group-hover:left-[110%] group-hover:opacity-100" />
      </div>
    </Reveal>
  );
};

const Faq = ({ q, a }: { q: string; a: string }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className={`hairline rounded-2xl bg-ink-900/60 transition-colors ${open ? 'border-brand-400/40' : ''}`}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-6 px-5 py-4 text-left"
        aria-expanded={open}
      >
        <span className="font-display text-[15px] font-semibold text-white">{q}</span>
        <ChevronDown className={`w-4 h-4 shrink-0 text-white/50 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      <div className={`faq-body ${open ? 'is-open' : ''}`}>
        <div><p className="px-5 pb-5 text-sm leading-relaxed text-white/65">{a}</p></div>
      </div>
    </div>
  );
};

const SECTION_IDS = ['studio', 'engines', 'free', 'compare', 'agent', 'faq'];

const SHOTS = [
  '360 ORBIT · 85mm · KODAK 250',
  'CRASH ZOOM · 24mm · MOODY NOIR',
  'FPV DRONE · 16mm · GOLDEN HOUR',
  'DOLLY ZOOM · 50mm · HARD LIGHT',
];

const STAGES: [string, string][] = [
  ['queued', '0:04'],
  ['rendering on the GPU', '0:21'],
  ['copying the clip', '0:36'],
  ['download', 'ready'],
];

const NAV_LINKS = [
  { href: '#studio', label: 'Studio' },
  { href: '#engines', label: 'Engines' },
  { href: '#free', label: "What 'free' means" },
  { href: '#compare', label: 'vs Higgsfield' },
  { href: '#agent', label: '3D Agent' },
  { href: '#faq', label: 'FAQ' },
];

const LandingPage = () => {
  const [menuOpen, setMenuOpen] = useState(false);
  const { progress, scrolled } = useScrollState();
  const active = useActiveSection(SECTION_IDS);
  const monitorRef = useParallax<HTMLDivElement>(10);
  // the monitor mock cycles through the studio's real stage names
  const stageIndex = useCycle([0, 1, 2, 3], 2400);
  const shot = useCycle(SHOTS, 3200);
  useAutoReveal();
  return (
    <div className="min-h-screen bg-ink-950 text-white">
      {/* ---------------------------------------------------------------- nav */}
      <nav
        className={`sticky top-0 z-50 border-b bg-ink-950/80 backdrop-blur-xl transition-all duration-300 ${
          scrolled ? 'border-white/10 shadow-[0_10px_40px_-24px_rgba(0,0,0,.9)]' : 'border-white/5'
        }`}
      >
        {/* scroll progress hairline */}
        <div
          className="absolute bottom-0 left-0 h-px w-full origin-left bg-gradient-to-r from-brand-400 via-neon-violet to-neon-cyan"
          style={{ transform: `scaleX(${progress})`, transition: 'transform .12s linear' }}
        />
        <div className={`mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 transition-all duration-300 sm:px-6 lg:px-8 ${scrolled ? 'h-14' : 'h-16'}`}>
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-neon-violet shadow-glow">
              <Clapperboard className="h-5 w-5 text-white" />
            </span>
            <span className="font-display text-lg font-bold tracking-tight">WriteLoop</span>
            <span className="ml-1 hidden rounded-md bg-white/5 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-white/55 sm:inline">
              video studio
            </span>
          </div>
          <nav className="hidden items-center gap-7 text-sm text-white/65 md:flex" aria-label="Sections">
            {NAV_LINKS.map((l) => {
              const id = l.href.replace('#', '');
              const on = active === id;
              return (
                <a
                  key={l.href}
                  href={l.href}
                  className={`relative py-2 transition-colors hover:text-white ${on ? 'text-white' : ''}`}
                >
                  {l.label}
                  <span
                    className={`absolute -bottom-0.5 left-0 h-px w-full origin-left bg-brand-300 transition-transform duration-300 ${
                      on ? 'scale-x-100' : 'scale-x-0'
                    }`}
                  />
                </a>
              );
            })}
          </nav>
          <div className="hidden items-center gap-3 md:flex">
            <Link to="/login" className="px-2 py-2 text-sm font-medium text-white/70 hover:text-white">Log in</Link>
            <Link
              to="/register"
              className="flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-ink-950 transition hover:bg-brand-100"
            >
              Start free <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {/* phones get a menu instead of a horizontally scrolling link row */}
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-label="Menu"
            className="grid h-11 w-11 place-items-center rounded-xl hairline glass text-white md:hidden"
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
        {menuOpen && (
          <div className="border-t border-white/5 bg-ink-950/95 px-4 py-3 backdrop-blur-xl md:hidden">
            <div className="grid gap-1">
              {NAV_LINKS.map((l) => (
                <a
                  key={l.href}
                  href={l.href}
                  onClick={() => setMenuOpen(false)}
                  className="flex min-h-[44px] items-center justify-between rounded-lg px-3 text-sm text-white/70 hover:bg-white/5 hover:text-white"
                >
                  {l.label} <ChevronDown className="h-4 w-4 -rotate-90 opacity-40" />
                </a>
              ))}
            </div>
            <div className="mt-2 flex gap-2 border-t border-white/5 pt-3">
              <Link to="/login" onClick={() => setMenuOpen(false)} className="flex-1 rounded-xl hairline glass px-4 py-3 text-center text-sm font-semibold text-white/85">
                Log in
              </Link>
              <Link to="/register" onClick={() => setMenuOpen(false)} className="flex-1 rounded-xl bg-white px-4 py-3 text-center text-sm font-semibold text-ink-950">
                Start free
              </Link>
            </div>
          </div>
        )}
      </nav>

      {/* --------------------------------------------------------------- hero */}
      <header id="studio" className="stage grain-live grain relative overflow-hidden">
        {/* drifting light field — pure CSS, GPU-composited, off for reduced motion */}
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          <span className="orb orb-a left-[-10%] top-[-18%] h-[420px] w-[420px] bg-brand-600/25" />
          <span className="orb orb-b right-[-8%] top-[6%] h-[380px] w-[380px] bg-neon-violet/20" />
          <span className="orb orb-c bottom-[-22%] left-[38%] h-[340px] w-[340px] bg-neon-cyan/12" />
        </div>
        <div className="mx-auto max-w-7xl px-4 pb-20 pt-16 sm:px-6 lg:px-8 lg:pb-28 lg:pt-24">
          <div className="relative grid items-center gap-14 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <Eyebrow>
                <Zap className="h-3.5 w-3.5" /> Free AI video studio · open models · no card
              </Eyebrow>
              <h1 data-reveal="wait" className="font-display rv rv-up mt-6 text-[2.6rem] font-bold leading-[1.05] tracking-tight [text-wrap:balance] sm:text-6xl lg:text-[4.2rem]">
                Cinematic AI video,
                <br />
                <span className="text-gradient-live">without the credit meter.</span>
              </h1>
              <p data-reveal="wait" className="rv rv-up mt-6 max-w-2xl text-lg leading-relaxed text-white/70">
                WriteLoop directs open video models — <span className="text-white">Wan 2.2</span> and{' '}
                <span className="text-white">LTX-2</span> — running on Hugging Face&apos;s free ZeroGPUs.
                Choose a camera move, a grade and a lens; get a finished, sound-on MP4 in your library.
                There is a free embeddable 3D agent too, and scripts, emails and captions come in the box as a side
                dish, not the meal.
              </p>

              <div data-reveal="wait" style={{ transitionDelay: '120ms' }} className="rv rv-up mt-9 flex flex-col gap-3 sm:flex-row">
                <Link
                  to="/register"
                  className="group relative flex items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-brand-500 to-neon-violet px-7 py-4 text-base font-semibold text-white shadow-glow transition-transform duration-300 hover:scale-[1.02] active:scale-[.99]"
                >
                  <span className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 -skew-x-12 bg-white/30 blur-md transition-all duration-700 group-hover:left-[120%]" />
                  Open the video studio
                  <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
                </Link>
                <a
                  href="#free"
                  className="flex items-center justify-center gap-2 rounded-xl hairline glass px-7 py-4 text-base font-semibold text-white/85 transition hover:bg-white/10"
                >
                  Show me the real limits
                </a>
              </div>

              <dl className="mt-12 grid max-w-2xl grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-4">
                {[
                  { to: 25, suffix: '', label: 'camera moves' },
                  { to: 2, suffix: '', label: 'open engines' },
                  { to: 10, suffix: 's', label: 'longest take' },
                  { to: 0, prefix: '$', suffix: '', label: 'to render' },
                ].map((stat, i) => (
                  <Reveal key={stat.label} as="div" delay={i * 90}>
                    <dt className="font-display text-3xl font-bold text-white">
                      <Counter to={stat.to} prefix={stat.prefix} suffix={stat.suffix} duration={900 + i * 120} />
                    </dt>
                    <dd className="mt-1 text-xs uppercase tracking-wider text-white/45">{stat.label}</dd>
                    <span className="mt-2 block h-px w-10 origin-left bg-gradient-to-r from-brand-400 to-transparent rule-draw" />
                  </Reveal>
                ))}
              </dl>

              <a
                href="#studio-strip"
                aria-label="Scroll to the camera moves"
                className="float-slow mt-14 hidden items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-white/35 transition-colors hover:text-white/70 lg:flex"
              >
                <span className="grid h-8 w-8 place-items-center rounded-full hairline">
                  <ChevronDown className="h-4 w-4" />
                </span>
                scroll
              </a>
            </div>

            {/* monitor mock */}
            <div className="lg:col-span-5">
              <div ref={monitorRef} className="parallax relative rounded-3xl hairline bg-ink-900/90 p-3 shadow-monitor">
                <div className="flex items-center justify-between px-2 pb-3">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-red-400/70" />
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-300/70" />
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/70" />
                  </div>
                  <p className="font-mono text-[10px] uppercase tracking-widest text-white/40">writeloop · render monitor</p>
                </div>
                <div className="relative aspect-video overflow-hidden rounded-2xl bg-ink-950">
                  <div className="absolute inset-0 animate-kenburns bg-[radial-gradient(circle_at_25%_25%,rgba(53,99,255,0.6),transparent_50%),radial-gradient(circle_at_80%_65%,rgba(163,230,53,0.28),transparent_55%),linear-gradient(160deg,#0b0b12,#22222f)]" />
                  <div className="absolute inset-0 grain" />
                  <div className="pointer-events-none absolute inset-0">
                    <div className="absolute left-1/2 top-0 h-full w-px bg-white/10" />
                    <div className="absolute left-0 top-1/2 h-px w-full bg-white/10" />
                    <div className="absolute inset-[8%] rounded-lg border border-dashed border-white/15" />
                    <div className="absolute inset-x-0 top-0 h-1/3 bg-gradient-to-b from-white/10 to-transparent animate-scan" />
                  </div>
                  <div className="absolute left-4 top-4 flex items-center gap-2 rounded-full bg-black/60 px-3 py-1.5 backdrop-blur">
                    <Aperture className="h-3.5 w-3.5 animate-spin [animation-duration:9s] text-neon-cyan" />
                    <span className="font-mono text-[11px] text-white/80">{shot}</span>
                  </div>
                  <span aria-hidden className="absolute right-4 top-4 flex items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 font-mono text-[9px] uppercase tracking-wider text-white/60">
                    <span className="relative grid h-1.5 w-1.5 place-items-center">
                      <span className="absolute inset-0 rounded-full bg-red-400/70 pulse-ring" />
                      <span className="h-1.5 w-1.5 rounded-full bg-red-400" />
                    </span>
                    live
                  </span>
                  <div className="absolute bottom-4 left-4 right-4">
                    <div className="mb-2 flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-white/55">
                      <span>ltx-2 · 24fps · 768×448</span>
                      <span className="flex items-center gap-1"><Volume2 className="h-3 w-3" /> audio on</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div className="scrub h-full w-full rounded-full bg-gradient-to-r from-brand-400 to-neon-cyan animate-shimmer bg-[length:200%_100%]" />
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 px-1 pt-3">
                  {STAGES.map(([phase, t], i) => {
                    const on = i <= stageIndex;
                    return (
                      <div
                        key={phase}
                        className={`rounded-xl px-3 py-2 transition-all duration-500 ${
                          on ? 'bg-white/[0.09] ring-1 ring-inset ring-white/10' : 'bg-white/[0.03]'
                        }`}
                      >
                        <p className={`text-[10px] uppercase tracking-wider transition-colors ${on ? 'text-white/60' : 'text-white/30'}`}>
                          {phase}
                        </p>
                        <p className="font-mono text-xs text-white/85">
                          {t}
                          {i === stageIndex && <span className="caret ml-0.5 inline-block h-3 w-[2px] translate-y-0.5 bg-brand-300" />}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
              <p className="mt-3 text-center text-xs text-white/40">
                Real UI states from the studio. Nothing here is a rendered promise.
              </p>
            </div>
          </div>
        </div>
      </header>

      {/* ------------------------------------------------- shot preview strip */}
      <section id="studio-strip" className="border-y border-white/5 bg-ink-900/40 py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold sm:text-3xl">Direct it, don&apos;t describe it</h2>
              <p className="mt-2 max-w-2xl text-sm text-white/60">
                Every preset below is a real option in the studio. Pick one and WriteLoop writes the shot
                language the model understands — you never have to learn the vocabulary first.
              </p>
            </div>
            <Link to="/register" className="flex items-center gap-1.5 text-sm font-semibold text-brand-200 hover:text-white">
              Try them all <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <Reveal variant="mask" className="mb-6 h-px w-full bg-gradient-to-r from-brand-400/60 via-neon-violet/40 to-transparent rule-draw" />
          <div className="grid grid-cols-2 items-start gap-4 md:grid-cols-4">
            <ShotCard move="Crash Zoom In" look="Neon Night" ratio="9:16" glyph="⚡" />
            <ShotCard move="FPV Drone Pass" look="Golden Hour" ratio="16:9" glyph="🚁" delay={80} />
            <ShotCard move="360 Orbit" look="High-Key Commercial" ratio="1:1" glyph="🥿" delay={160} />
            <ShotCard move="Dolly Zoom (Vertigo)" look="Hard-Light Noir" ratio="2.39:1" glyph="🌀" delay={240} />
          </div>

          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {MOVE_GROUPS.map((g, idx) => (
              <Reveal
                key={g.group}
                as="div"
                delay={idx * 80}
                className="hairline rounded-2xl bg-ink-900/60 p-5 transition-transform duration-300 hover:-translate-y-0.5"
              >
                <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-brand-200/80">{g.group}</p>
                <p className="mt-1.5 font-display text-base font-semibold">{g.blurb}</p>
                <ul className="mt-3 space-y-1.5">
                  {g.moves.map((m) => (
                    <li
                      key={m}
                      className="group/move flex items-center gap-2 text-sm text-white/65 transition-colors hover:text-white"
                    >
                      <Camera className="h-3.5 w-3.5 shrink-0 text-white/30 transition-transform duration-300 group-hover/move:scale-125 group-hover/move:text-brand-200" /> {m}
                    </li>
                  ))}
                </ul>
              </Reveal>
            ))}
          </div>

          <div className="mt-8">
            <p className="mb-2.5 text-xs uppercase tracking-wider text-white/40">Looks &amp; grades you can pick</p>
            <Marquee items={LOOKS} speed={30} className="rounded-2xl hairline bg-ink-900/60 py-3" />
          </div>
        </div>
      </section>

      {/* -------------------------------------------------------- how it works */}
      <section className="py-20 lg:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl">
            <Eyebrow><Layers className="h-3.5 w-3.5" /> The pipeline</Eyebrow>
            <h2 data-reveal="wait" className="rv rv-mask font-display mt-5 text-3xl font-bold sm:text-4xl">Four steps, zero setup</h2>
            <p className="mt-3 text-white/60">
              No ComfyUI graph, no API key shopping, no local VRAM requirements. The heavy lifting is
              someone else&apos;s free GPU and a prompt written the way these models like it.
            </p>
          </div>
          <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => {
              const Icon = s.icon;
              return (
                <Reveal
                  key={s.title}
                  as="div"
                  delay={i * 90}
                  className="group relative hairline rounded-2xl bg-ink-900/60 p-6 transition-colors duration-300 hover:border-white/20"
                >
                  <span className="absolute right-5 top-5 font-mono text-xs text-white/25">0{i + 1}</span>
                  <div className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-brand-500/25 to-neon-violet/20 text-brand-200">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="font-display mt-5 text-base font-semibold">{s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-white/60">{s.body}</p>
                  <span className="absolute inset-x-6 bottom-0 h-px origin-left scale-x-0 bg-gradient-to-r from-brand-400 to-transparent transition-transform duration-500 group-hover:scale-x-100" />
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------- engines */}
      <section id="engines" className="border-t border-white/5 bg-ink-900/40 py-20 lg:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <Eyebrow><Cpu className="h-3.5 w-3.5" /> Engines</Eyebrow>
              <h2 data-reveal="wait" className="rv rv-mask font-display mt-5 text-3xl font-bold sm:text-4xl">Open weights, not a borrowed API</h2>
              <p className="mt-3 text-white/60">
                Two engines today, both runnable by you tomorrow. Specs below are read from the Spaces&apos; own
                <code className="mx-1 rounded bg-white/10 px-1.5 py-0.5 font-mono text-xs">app.py</code>
                on 13 Dec 2026 — which is exactly how WriteLoop knows what to ask them for.
              </p>
            </div>
            <p className="max-w-xs text-xs leading-relaxed text-white/40">
              Routing is automatic: text-to-video goes to LTX-2; an uploaded frame can go to either.
              If a Space is saturated the studio says so instead of failing silently.
            </p>
          </div>

          <div className="mt-10 grid gap-6 lg:grid-cols-2">
            {ENGINES.map((e, i) => (
              <div
                key={e.id}
                data-reveal="wait"
                style={{ transitionDelay: `${i * 110}ms` }}
                className="rv rv-left group relative overflow-hidden rounded-3xl hairline bg-ink-900/70 p-7 transition-transform duration-500 hover:-translate-y-1"
              >
                <div className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${e.tone} opacity-60`} />
                <div className="relative">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-2xl">{e.emoji}</p>
                      <h3 className="font-display mt-2 text-xl font-bold">{e.name}</h3>
                      <p className="text-sm text-white/55">{e.maker} · {e.tagline}</p>
                    </div>
                    <span className="rounded-full bg-black/40 px-2.5 py-1 font-mono text-[10px] text-white/55">ZeroGPU</span>
                  </div>
                  <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
                    {e.specs.map(([k, v]) => (
                      <div key={k}>
                        <dt className="text-[11px] uppercase tracking-wider text-white/40">{k}</dt>
                        <dd className="text-white/80">{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-5 rounded-xl bg-black/30 px-4 py-3 text-sm text-white/70">
                    <span className="text-white/45">Best for: </span>{e.best}
                  </p>
                  <a
                    href={`https://huggingface.co/spaces/${e.space}`}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="mt-4 inline-flex items-center gap-1.5 font-mono text-xs text-brand-200 hover:text-white"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> huggingface.co/spaces/{e.space}
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* --------------------------------------------------- honest free math */}
      <section id="free" className="py-20 lg:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-12 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <Eyebrow><HardDrive className="h-3.5 w-3.5" /> The honest part</Eyebrow>
              <h2 data-reveal="wait" className="rv rv-mask font-display mt-5 text-3xl font-bold sm:text-4xl">
                Free GPU time is the ceiling. Here are the numbers.
              </h2>
              <p className="mt-4 text-white/65 leading-relaxed">
                Every serious &ldquo;free AI video&rdquo; claim bottoms out in one question: whose GPUs, and how
                many minutes. Ours are Hugging Face ZeroGPU minutes on public Spaces. They are genuinely free and
                genuinely metered. We would rather tell you the exact allowance than hide it behind a signup wall.
              </p>
              <ul className="mt-6 space-y-3 text-sm text-white/70">
                {[
                  'Quota resets 24h after your first GPU use, not at midnight.',
                  'One LTX-2 clip can consume most of a free day — short Wan 2.2 clips are ~40–90s of GPU.',
                  'The studio shows an estimated GPU cost on every brief before you generate.',
                  'Bring your own Space or a free Colab GPU and WriteLoop renders as much as your hardware allows.',
                ].map((line, i) => (
                  <li
                    key={line}
                    data-reveal="wait"
                    style={{ transitionDelay: `${i * 90}ms` }}
                    className="rv rv-left flex gap-3"
                  >
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" /> {line}
                  </li>
                ))}
              </ul>
            </div>

            <div className="lg:col-span-7">
              <div className="overflow-hidden rounded-3xl hairline">
                <table className="w-full text-left text-sm">
                  <thead className="bg-white/[0.04] text-[11px] uppercase tracking-wider text-white/45">
                    <tr>
                      <th className="px-5 py-3.5 font-semibold">Access</th>
                      <th className="px-5 py-3.5 font-semibold">GPU / day</th>
                      <th className="hidden px-5 py-3.5 font-semibold sm:table-cell">≈ clips / day</th>
                      <th className="px-5 py-3.5 font-semibold">Queue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {QUOTA.map((q, i) => (
                      <tr
                        key={q.tier}
                        data-reveal="wait"
                        style={{ transitionDelay: `${120 + i * 90}ms` }}
                        className="rv rv-fade bg-ink-900/40 transition-colors hover:bg-white/[0.04]"
                      >
                        <td className="px-5 py-4">
                          <p className="font-medium text-white">{q.tier}</p>
                          <p className="text-xs text-white/45">{q.note}</p>
                        </td>
                        <td className="px-5 py-4 font-mono text-white/85">{q.minutes} min</td>
                        <td className="hidden px-5 py-4 text-white/70 sm:table-cell">
                          {q.minutes === 2 ? '0–1 short' : q.minutes === 5 ? '1 LTX-2 or 4–6 Wan' : '8–12'}
                        </td>
                        <td className="px-5 py-4 text-white/70 capitalize">
                          {q.minutes === 40 ? 'high' : q.minutes === 5 ? 'medium' : 'low'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                {[
                  { icon: Clock, k: 'Queue first', v: 'Shared Spaces put you behind other people. We show queue vs GPU time separately.' },
                  { icon: Film, k: 'Kept on our disk', v: 'Finished MP4s are copied off the Space into your library. Self-host, or wire the storage dir to a volume or bucket, so they outlive a restart.' },
                  { icon: ImageIcon, k: 'Frames in', v: 'Image-to-video accepts a still up to 8 MB as the first frame.' },
                ].map((c) => {
                  const Icon = c.icon;
                  return (
                    <div key={c.k} className="hairline rounded-2xl bg-ink-900/60 p-4">
                      <Icon className="h-4 w-4 text-brand-200" />
                      <p className="mt-2.5 text-sm font-semibold">{c.k}</p>
                      <p className="mt-1 text-xs leading-relaxed text-white/55">{c.v}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------- higgsfield compare */}
      <section id="compare" className="border-y border-white/5 bg-ink-900/40 py-20 lg:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl">
            <Eyebrow><Video className="h-3.5 w-3.5" /> Head to head</Eyebrow>
            <h2 data-reveal="wait" className="rv rv-mask font-display mt-5 text-3xl font-bold sm:text-4xl">WriteLoop vs Higgsfield</h2>
            <p className="mt-3 text-white/60">
              Higgsfield is a good product — it is also a metered one. Below is what each side genuinely does today,
              including the four places Higgsfield is ahead. Prices read from Higgsfield&apos;s public pricing and
              three independent trackers in December 2026; credits ≈ $0.049 each on Plus.
            </p>
          </div>

          <div className="mt-10 overflow-x-auto rounded-3xl hairline scrollbar-dark">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 bg-white/[0.04] text-[11px] uppercase tracking-wider text-white/50">
                  <th className="px-5 py-4 font-semibold"> </th>
                  <th className="px-5 py-4 font-semibold">
                    <span className="flex items-center gap-2 normal-case text-white">
                      <Clapperboard className="h-4 w-4 text-brand-200" /> WriteLoop
                    </span>
                  </th>
                  <th className="px-5 py-4 font-semibold"><span className="normal-case text-white/85">Higgsfield</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {COMPARISON.map((row, i) => (
                  <tr
                    key={row.label}
                    data-reveal="wait"
                    style={{ transitionDelay: `${i * 60}ms` }}
                    className="rv rv-fade align-top transition-colors hover:bg-white/[0.03]"
                  >
                    <td className="px-5 py-4 font-medium text-white/85">{row.label}</td>
                    <td className={`px-5 py-4 ${row.verdict === 'us' ? 'text-emerald-300/90' : 'text-white/70'}`}>
                      <span className="flex gap-2">
                        {row.verdict === 'us' && <Check className="mt-0.5 h-4 w-4 shrink-0" />}
                        <span>{row.us}</span>
                      </span>
                    </td>
                    <td className={`px-5 py-4 ${row.verdict === 'them' ? 'text-white/85' : 'text-white/55'}`}>
                      <span className="flex gap-2">
                        {row.verdict === 'them' && <span className="mt-0.5 text-neon-amber">◆</span>}
                        <span>{row.them}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-xs text-white/40">
            ◆ = Higgsfield is stronger here. We would rather you learn that from this table than discover it after
            rendering 40 clips.
          </p>
        </div>
      </section>

      {/* ------------------------------------------------ secondary: the writer */}
      <AgentShowcase />

      <section className="py-20 lg:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid items-center gap-10 rounded-3xl hairline bg-gradient-to-br from-ink-900 to-ink-850 p-8 lg:grid-cols-12 lg:p-12">
            <div className="lg:col-span-7">
              <Eyebrow><Sparkles className="h-3.5 w-3.5" /> Also in the box</Eyebrow>
              <h2 data-reveal="wait" className="rv rv-mask font-display mt-5 text-2xl font-bold sm:text-3xl">
                A writer for the words around the clip
              </h2>
              <p className="mt-3 text-white/65 leading-relaxed">
                This used to be the whole product. It is now one tab: 30-second scripts, shot lists that map to the
                studio&apos;s camera presets, hooks, launch emails, product copy, captions — generated through a free
                hosted-chat path with a paid fallback if you bring a key. When the free endpoints are rate-limited the
                app tells you plainly instead of saving fake copy into your history.
              </p>
            </div>
            <div className="lg:col-span-5">
              <ul className="grid grid-cols-2 gap-2.5 text-sm">
                {[
                  'Video script (30s)', 'Shot list + camera', 'Scroll-stopping hooks', 'Launch email sequence',
                  'Professional email', 'Blog outline', 'Twitter thread', 'Instagram caption',
                  'Product description', 'Marketing copy', 'LinkedIn outreach', 'YouTube idea',
                ].map((t, i) => (
                  <li
                    key={t}
                    data-reveal="wait"
                    style={{ transitionDelay: `${(i % 6) * 60}ms` }}
                    className="rv rv-scale flex items-center gap-2 rounded-xl bg-white/[0.04] px-3 py-2 text-white/70"
                  >
                    <Check className="h-3.5 w-3.5 shrink-0 text-brand-200" /> {t}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* ----------------------------------------------------------------- faq */}
      <section id="faq" className="border-t border-white/5 py-20 lg:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-10 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <Eyebrow>Questions</Eyebrow>
              <h2 data-reveal="wait" className="rv rv-mask font-display mt-5 text-3xl font-bold sm:text-4xl">Straight answers</h2>
              <p className="mt-3 text-sm text-white/55">
                Straight answers about the free video pool and the free 3D agent.
              </p>
            </div>
            <div className="space-y-3 lg:col-span-8">
              {FAQS.map((f) => <Faq key={f.q} {...f} />)}
            </div>
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------------- cta */}
      <section className="relative overflow-hidden py-20">
        <div className="stage grain-live grain absolute inset-0" />
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          <span className="orb orb-b left-[8%] top-[-10%] h-[320px] w-[320px] bg-brand-600/20" />
          <span className="orb orb-c right-[10%] bottom-[-16%] h-[300px] w-[300px] bg-neon-violet/18" />
        </div>
        <div className="relative mx-auto max-w-4xl px-4 text-center sm:px-6">
          <h2 className="font-display text-3xl font-bold sm:text-5xl">
            Render your first shot tonight.
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-white/65">
            Sign up, pick a camera move, press generate. No card, no credits, no watermark from us — just the free
            GPU allowance and an MP4 in your library.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              to="/register"
              className="group relative flex items-center gap-2 overflow-hidden rounded-xl bg-white px-7 py-4 text-base font-semibold text-ink-950 shadow-[0_20px_60px_-24px_rgba(53,99,255,.9)] transition-transform duration-300 hover:scale-[1.03] active:scale-[.99]"
            >
              <span className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 -skew-x-12 bg-gradient-to-r from-transparent via-brand-500/25 to-transparent opacity-0 transition-all duration-700 group-hover:left-[110%] group-hover:opacity-100" />
              Create free account <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
            </Link>
            <Link
              to="/login"
              className="flex items-center gap-2 rounded-xl hairline glass px-7 py-4 text-base font-semibold text-white/85 hover:bg-white/10"
            >
              I already have one
            </Link>
          </div>
          <p className="mt-6 flex items-center justify-center gap-2 text-xs text-white/40">
            <Music4 className="h-3.5 w-3.5" /> Open models on Hugging Face ZeroGPU · no paid video API in the pipeline
          </p>
        </div>
      </section>

      <footer className="border-t border-white/5 py-10">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-4 sm:px-6 md:flex-row md:items-center lg:px-8">
          <div className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-brand-500 to-neon-violet">
              <Clapperboard className="h-4 w-4 text-white" />
            </span>
            <div>
              <p className="font-display text-sm font-bold">WriteLoop</p>
              <p className="text-xs text-white/40">Free AI video studio · scripts, emails and captions as a side feature</p>
            </div>
          </div>
          <p className="max-w-md text-[11px] leading-relaxed text-white/35">
            Model specs verified from the Hugging Face Spaces&apos; source on 13 Dec 2026. Higgsfield figures from its
            public pricing page and third-party trackers, December 2026, and will drift — so will we instead of
            pretending otherwise. Wan 2.2 weights are Apache-2.0; LTX-2 ships under Lightricks&apos; open-weights licence.
          </p>
        </div>
      </footer>
    </div>
  );
};

export default LandingPage;
