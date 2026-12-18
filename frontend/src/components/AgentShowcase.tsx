/**
 * Landing-page showcase for the embeddable 3D agent.
 *
 * Two things matter here for UX and for cost:
 *  1. Three.js plus the voice layer is lazy-loaded, and only when someone
 *     actually clicks — nobody's phone downloads a 3D engine for a section they
 *     scroll past.
 *  2. The demo runs the *same component* the embed iframe serves, so what the
 *     landing page promises is literally what ships.
 */
import { lazy, Suspense, useState } from 'react';
import { Reveal } from './Motion';
import { Code2, MousePointerClick, Sparkles, Volume2, Zap } from 'lucide-react';
import { AgentPersona, fetchPersonas } from '../lib/agent';

const AgentWidget = lazy(() => import('../components/AgentWidget'));

/**
 * Three ways to get a 3D agent, in the order a builder would actually weigh them.
 * One line each: the landing page sells, the README argues.
 */
const ROUTES: { title: string; body: string; badge: string; good: boolean }[] = [
  {
    title: 'iframe a Hugging Face Space',
    body: 'Fast to stand up, but the model, prompt, uptime and data handling belong to a stranger.',
    badge: 'yours? no',
    good: false,
  },
  {
    title: 'Build on three.ws',
    body: 'Apache-2.0 stack: rigged GLB avatars, 52 ARKit blendshapes, free-first model routing.',
    badge: 'more work',
    good: true,
  },
  {
    title: 'Own the loop — what WriteLoop ships',
    body: 'Your persona and knowledge on the server, face and voice on the visitor’s device.',
    badge: 'no bill',
    good: true,
  },
];

const AgentShowcase = () => {
  const [live, setLive] = useState(false);
  const [personas, setPersonas] = useState<AgentPersona[] | null>(null);
  const [personaId, setPersonaId] = useState('studio-guide');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stub, setStub] = useState(false);

  const wake = async () => {
    setLive(true);
    setLoading(true);
    try {
      const data = await fetchPersonas();
      setPersonas(data.personas);
      setStub(Boolean(data.stub));
      const first = data.personas.find((p) => p.id === 'studio-guide') || data.personas[0];
      if (first) setPersonaId(first.id);
    } catch {
      setError('Could not reach the agent service. The text box below still needs the API online.');
    } finally {
      setLoading(false);
    }
  };

  const persona = personas?.find((p) => p.id === personaId) || null;

  return (
    <section id="agent" data-ambient className="border-t border-white/5 bg-ink-900/40 py-20 lg:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid items-start gap-12 lg:grid-cols-12">
          {/* -------------------------------------------------------- copy */}
          <div className="lg:col-span-7">
            <span className="inline-flex items-center gap-2 rounded-full hairline glass px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-brand-200">
              <Sparkles className="h-3.5 w-3.5" /> Second free surface
            </span>
            <h2 className="font-display mt-5 text-3xl font-bold sm:text-4xl">
              Embed a free, interactive 3D agent on your website
            </h2>
            <p className="mt-4 max-w-2xl leading-relaxed text-white/65">
              A talking agent normally means three paid services stapled together: an avatar renderer, a text-to-speech
              vendor and an LLM API. Two of those three are already free and sitting in your visitor&apos;s browser.
              WriteLoop draws the body with Three.js, speaks with the operating system&apos;s own voice, and keeps only
              the brain on our server — so the embed is a single <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[12px]">&lt;iframe&gt;</code> and
              your bill does not move.
            </p>

            <div className="mt-8 grid gap-3 sm:grid-cols-3">
              {[
                { icon: Code2, k: '~2 min', v: 'paste one iframe, no SDK' },
                { icon: Volume2, k: '0 ₹', v: 'voice + 3D run on-device' },
                { icon: Zap, k: '12 / min', v: 'per-visitor reply budget' },
              ].map((stat, i) => {
                const Icon = stat.icon;
                return (
                  <Reveal
                    key={stat.k}
                    as="div"
                    delay={i * 40}
                    className="hairline sheen rounded-xl bg-ink-850/70 p-4 transition-transform duration-240 ease-soft hover:-translate-y-0.5"
                  >
                    <Icon className="h-4 w-4 text-brand-200" />
                    <p className="font-display mt-3 text-xl font-bold text-white">{stat.k}</p>
                    <p className="mt-0.5 text-[12px] leading-snug text-white/55">{stat.v}</p>
                  </Reveal>
                );
              })}
            </div>

            <div className="mt-10">
              <h3 className="font-display text-sm font-semibold uppercase tracking-[0.14em] text-white/45">
                The three ways to do this
              </h3>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {ROUTES.map((route, i) => (
                  <Reveal
                    key={route.title}
                    as="div"
                    delay={i * 100}
                    className="group hairline relative overflow-hidden rounded-xl bg-ink-900/60 p-4 transition-transform duration-240 ease-soft hover:-translate-y-0.5"
                  >
                    <span
                      className={
                        route.good
                          ? 'rounded-md bg-emerald-400/15 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wide text-emerald-300'
                          : 'rounded-md bg-amber-400/15 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wide text-amber-300'
                      }
                    >
                      {route.badge}
                    </span>
                    <p className="font-display mt-2.5 text-[13px] font-semibold leading-snug text-white">{route.title}</p>
                    <p className="mt-1.5 text-[12px] leading-relaxed text-white/55">{route.body}</p>
                    <span className="absolute inset-x-4 bottom-0 h-px origin-left scale-x-0 bg-gradient-to-r from-brand-400 to-transparent transition-transform duration-380 ease-soft group-hover:scale-x-100" />
                  </Reveal>
                ))}
              </div>
            </div>
          </div>

          {/* -------------------------------------------------------- demo */}
          <div className="lg:col-span-5">
            <div className="lg:sticky lg:top-24">
              {!live ? (
                <button
                  type="button"
                  onClick={() => void wake()}
                  className="stage grain group relative block w-full overflow-hidden rounded-xl hairline text-left"
                >
                  <div className="absolute inset-x-0 top-0 h-full">
                    <div className="absolute left-1/2 top-1/2 h-[360px] w-[360px] -translate-x-1/2 -translate-y-[58%] rounded-full bg-[radial-gradient(circle,rgba(53,99,255,0.35),transparent_62%)] blur-xl transition-transform duration-380 ease-soft group-hover:scale-110" />
                    {/* poster face: pure CSS, so the section costs nothing before a click */}
                    <div className="absolute left-1/2 top-[38%] -translate-x-1/2 -translate-y-1/2">
                      <div className="relative h-52 w-44 rounded-[46%] bg-gradient-to-b from-ink-700 to-ink-900 shadow-[inset_0_2px_20px_rgba(140,180,255,0.25)]">
                        <div className="absolute inset-x-6 top-14 flex justify-between">
                          {[0, 1].map((i) => (
                            <span key={i} className="h-6 w-6 rounded-full bg-gradient-to-b from-brand-100 to-brand-500 shadow-[0_0_18px_rgba(53,99,255,0.8)]" />
                          ))}
                        </div>
                        <div className="absolute inset-x-10 bottom-12 h-7 origin-bottom scale-y-[0.28] rounded-full bg-brand-400/70 shadow-[0_0_16px_rgba(89,139,255,0.8)] transition-transform duration-380 ease-soft group-hover:scale-y-100" />
                        <div className="absolute inset-x-0 top-6 mx-auto h-1.5 w-24 rounded-full bg-white/10" />
                      </div>
                    </div>
                    <span className="absolute left-4 top-4 rounded-md bg-black/50 px-2 py-1 osd text-white/60">
                      three.js + web speech
                    </span>
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent p-6">
                      <p className="flex items-center gap-2 font-display text-base font-semibold text-white">
                        <MousePointerClick className="h-4 w-4 text-brand-200" />
                        {loading ? 'Starting the engine…' : 'Wake the agent — try it here'}
                      </p>
                      <p className="mt-1 text-[12px] leading-relaxed text-white/55">
                        Starts WebGL and asks your browser for its voices. Nothing loads until you click.
                      </p>
                    </div>
                  </div>
                  <div className="relative aspect-[4/5] w-full" />
                </button>
              ) : (
                <Suspense
                  fallback={
                    <div className="grid h-[min(620px,86vh)] place-items-center rounded-xl hairline bg-ink-900 text-white/50">
                      <span className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em]">
                        <span className="h-1.5 w-1.5 animate-blink rounded-full bg-neon-cyan" /> loading 3D agent
                      </span>
                    </div>
                  }
                >
                  <AgentWidget
                    persona={persona}
                    personas={personas ?? undefined}
                    onPersonaChange={setPersonaId}
                    title={persona?.name || 'Loop'}
                    subtitle={persona?.role}
                    accent="#3563ff"
                    stub={stub}
                    className="h-[min(620px,86vh)]"
                  />
                </Suspense>
              )}
              {error && (
                <p className="mt-3 rounded-xl border border-amber-300/25 bg-amber-400/10 px-3 py-2 text-[11px] leading-relaxed text-amber-100/90">
                  {error}
                </p>
              )}
              <p className="mt-3 text-[11px] leading-relaxed text-white/40">
                Voice output uses your browser&apos;s installed voices; answers come from WriteLoop&apos;s free text
                provider. Recognition needs HTTPS and your permission — the text box always works.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default AgentShowcase;
