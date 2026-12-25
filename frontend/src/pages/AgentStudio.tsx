/**
 * Agent Studio — build a free 3D agent for your own site.
 *
 * Left: what the agent knows and how it looks. Right: the live agent, running
 * the same component the embed serves. Saving produces a public token that the
 * iframe carries; the knowledge text never leaves the server, so pasting the
 * snippet into a page does not publish your support notes in the source.
 */
import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  Info,
  Mic,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import AgentWidget from '../components/AgentWidget';
import { apiError } from '../api/axios';
import {
  AgentPreset,
  AgentPersona,
  AgentPersonasResponse,
  deletePreset,
  embedSnippet,
  fetchPersonas,
  floatingSnippet,
  listPresets,
  savePreset,
  siteOrigin,
} from '../lib/agent';

/* Grade stock, not the default UI rainbow: the accent tints the agent's emissive
   and its bubbles, and blue-on-black is the combination every generated 3D avatar
   ships with. These are the colours the studio's own looks are named after. */
const ACCENTS = ['#9E6636', '#E4A15B', '#C1554A', '#6E8F7B', '#3E7E8C', '#8C8578'];
const LANGS = ['en-US', 'en-GB', 'en-IN', 'hi-IN', 'es-ES', 'fr-FR', 'de-DE', 'pt-BR', 'ja-JP', 'ar-SA'];

const Card = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <div className={clsx('rounded-2xl border border-gray-200 bg-white p-5 shadow-sm', className)}>{children}</div>
);

const Field = ({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) => (
  <label className="block">
    <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-gray-500">{label}</span>
    {hint && <span className="ml-2 text-[11px] text-gray-400">{hint}</span>}
    <div className="mt-1.5">{children}</div>
  </label>
);

const inputClass =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100';

const CopyButton = ({ text, label = 'Copy snippet' }: { text: string; label?: string }) => {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          /* clipboard blocked (http, permissions) — the code stays selectable */
        }
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      }}
      className={clsx(
        'flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition',
        copied
          ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
          : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:text-gray-900',
      )}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? 'Copied' : label}
    </button>
  );
};

const AgentStudio = () => {
  const [meta, setMeta] = useState<AgentPersonasResponse | null>(null);
  const [personas, setPersonas] = useState<AgentPersona[]>([]);
  const [personaId, setPersonaId] = useState('support-desk');
  const [presets, setPresets] = useState<AgentPreset[]>([]);
  const [form, setForm] = useState({
    name: 'Support bot',
    knowledge: '',
    welcome: '',
    avatar_glb: '',
    voice_lang: 'en-US',
    voice_rate: 1,
    voice_pitch: 1,
  });
  const [accent, setAccent] = useState('#9E6636');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [tab, setTab] = useState<'iframe' | 'script'>('iframe');
  const [previewKey, setPreviewKey] = useState(0);

  useEffect(() => {
    fetchPersonas()
      .then((data) => {
        setMeta(data);
        setPersonas(data.personas);
        const preferred = data.personas.find((p) => p.id === 'support-desk') || data.personas[0];
        if (preferred) {
          setPersonaId(preferred.id);
          setForm((prev) => ({ ...prev, voice_lang: prev.voice_lang || preferred.voice.lang }));
        }
      })
      .catch((err) => setStatus({ kind: 'error', text: apiError(err, 'Could not load the agent personas.') }));
    listPresets().then(setPresets).catch(() => undefined);
  }, []);

  useEffect(() => {
    const found = personas.find((p) => p.id === personaId);
    if (found) setForm((prev) => ({ ...prev, voice_lang: prev.voice_lang || found.voice.lang }));
  }, [personaId, personas]);

  const persona = useMemo(() => personas.find((p) => p.id === personaId) || null, [personas, personaId]);
  const snippet = useMemo(() => {
    const preset = presets.find((p) => p.id === editingId);
    if (!preset) return 'Save the agent to get an embed code.';
    return tab === 'iframe' ? embedSnippet(preset.token) : floatingSnippet(preset.token);
  }, [editingId, presets, tab]);

  const loadedPreset = presets.find((p) => p.id === editingId) || null;

  const startNew = () => {
    setEditingId(null);
    setForm({ name: 'Support bot', knowledge: '', welcome: '', avatar_glb: '', voice_lang: persona?.voice.lang || 'en-US', voice_rate: 1, voice_pitch: 1 });
    setAccent('#9E6636');
    setStatus(null);
  };

  const edit = (preset: AgentPreset) => {
    setEditingId(preset.id);
    setPersonaId(preset.persona);
    setAccent(preset.accent);
    setForm({
      name: preset.name,
      knowledge: preset.knowledge ?? '',
      welcome: preset.welcome ?? '',
      avatar_glb: preset.avatar_glb ?? '',
      voice_lang: preset.voice_lang,
      voice_rate: preset.voice_rate,
      voice_pitch: preset.voice_pitch,
    });
    setStatus(null);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setStatus(null);
    try {
      const saved = await savePreset({
        name: form.name.trim() || 'My agent',
        persona: personaId,
        knowledge: form.knowledge.trim() || null,
        welcome: form.welcome.trim() || null,
        accent,
        voice_lang: form.voice_lang,
        voice_rate: Number(form.voice_rate),
        voice_pitch: Number(form.voice_pitch),
        avatar_glb: form.avatar_glb.trim() || null,
      } as Omit<AgentPreset, 'id' | 'token' | 'is_public' | 'created_at' | 'embed_path'>);
      const all = await listPresets().catch(() => [] as AgentPreset[]);
      setPresets(all);
      setEditingId(saved.id);
      setStatus({ kind: 'ok', text: `Saved. Paste the code below into any page — it works on Wix, Webflow, Shopify, WordPress or raw HTML.` });
    } catch (err) {
      setStatus({ kind: 'error', text: apiError(err, 'Could not save the agent.') });
    } finally {
      setSaving(false);
    }
  };

  const remove = async (preset: AgentPreset) => {
    try {
      await deletePreset(preset.id);
      setPresets((prev) => prev.filter((p) => p.id !== preset.id));
      if (editingId === preset.id) setEditingId(null);
    } catch (err) {
      setStatus({ kind: 'error', text: apiError(err, 'Could not delete that agent.') });
    }
  };

  const openEmbed = () => {
    if (!loadedPreset) return;
    window.open(`/widget/agent?p=${loadedPreset.token}`, '_blank', 'noopener');
  };

  return (
    <div className="space-y-6 pb-16">
      {/* ------------------------------------------------------------- header */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-gray-500">
            <Sparkles className="h-3.5 w-3.5 text-brand-500" /> embed surface
          </p>
          <h1 className="mt-1.5 font-display text-2xl font-bold text-gray-900 sm:text-[28px]">3D Agent Studio</h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-gray-600">
            A talking 3D agent you can embed anywhere, for free. The body renders with Three.js in your visitor’s
            browser and the voice comes from their operating system — WriteLoop only ever sees the text of the
            conversation, so there is no GPU time, no avatar vendor and no per-minute bill.
          </p>
        </div>
        {meta && !meta.enabled && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs text-amber-800">
            Agent replies are switched off on this server (<code className="font-mono">AGENT_ENABLED=false</code>).
          </div>
        )}
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
        {/* ---------------------------------------------------------- settings */}
        <form onSubmit={submit} className="space-y-5">
          <Card>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-gray-900">Who is it?</h2>
              {editingId && (
                <span className="rounded-md bg-brand-50 px-2 py-0.5 font-mono text-[10px] uppercase text-brand-700">
                  editing #{editingId}
                </span>
              )}
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {personas.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => {
                    setPersonaId(option.id);
                    setForm((prev) => ({ ...prev, voice_lang: option.voice.lang }));
                  }}
                  className={clsx(
                    'rounded-xl border p-3 text-left transition',
                    option.id === personaId
                      ? 'border-brand-500 bg-brand-50/70 shadow-[0_0_0_3px_rgba(169,110,60,0.14)]'
                      : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50',
                  )}
                >
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-gray-900">
                    {option.name}
                    {option.id === personaId && <Check className="h-3.5 w-3.5 text-brand-600" />}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium uppercase tracking-wide text-gray-400">{option.role}</p>
                  <p className="mt-1.5 text-xs leading-relaxed text-gray-600">{option.tagline}</p>
                </button>
              ))}
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Field label="Display name" hint="shown in the widget header">
                <input
                  value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                  className={inputClass}
                  maxLength={48}
                />
              </Field>
              <Field label="Opening line" hint="optional; the agent speaks it on demand">
                <input
                  value={form.welcome}
                  onChange={(event) => setForm({ ...form, welcome: event.target.value })}
                  className={inputClass}
                  maxLength={240}
                  placeholder="Hi — I can help you find a price or book a demo."
                />
              </Field>
            </div>
          </Card>

          <Card>
            <h2 className="font-display text-sm font-semibold text-gray-900">What does it know?</h2>
            <p className="mt-1 text-xs leading-relaxed text-gray-500">
              Paste product docs, prices, opening hours, shipping policy. Kept server-side and truncated to 4,000
              characters per reply — visitors see answers, never this text.
            </p>
            <textarea
              value={form.knowledge}
              onChange={(event) => setForm({ ...form, knowledge: event.target.value })}
              rows={7}
              className={clsx(inputClass, 'mt-3 font-mono text-xs leading-relaxed')}
              placeholder={'Refunds: 30 days, no questions asked.\nSupport hours: Mon–Fri 09:00–18:00 IST.\nPrices start at ₹0 — the studio is free.'}
            />
            <p className="mt-1.5 text-right font-mono text-[10px] text-gray-400">{form.knowledge.length} chars</p>
          </Card>

          <Card>
            <h2 className="font-display text-sm font-semibold text-gray-900">How does it look & sound?</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Accent">
                <div className="flex items-center gap-2">
                  {ACCENTS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setAccent(color)}
                      style={{ background: color }}
                      className={clsx(
                        'h-7 w-7 rounded-full border-2 transition',
                        accent === color ? 'border-gray-900' : 'border-transparent hover:scale-110',
                      )}
                      aria-label={`Accent ${color}`}
                    />
                  ))}
                  <input
                    type="color"
                    value={accent}
                    onChange={(event) => setAccent(event.target.value)}
                    className="h-7 w-9 cursor-pointer rounded border border-gray-200 bg-white"
                  />
                </div>
              </Field>
              <Field label="Voice language" hint="your visitor’s OS voices">
                <select
                  value={form.voice_lang}
                  onChange={(event) => setForm({ ...form, voice_lang: event.target.value })}
                  className={inputClass}
                >
                  {LANGS.map((code) => (
                    <option key={code} value={code}>{code}</option>
                  ))}
                </select>
              </Field>
              <Field label={`Speech rate · ${Number(form.voice_rate).toFixed(2)}×`}>
                <input
                  type="range" min={0.6} max={1.6} step={0.05}
                  value={form.voice_rate}
                  onChange={(event) => setForm({ ...form, voice_rate: Number(event.target.value) })}
                  className="w-full"
                />
              </Field>
              <Field label={`Pitch · ${Number(form.voice_pitch).toFixed(2)}`}>
                <input
                  type="range" min={0.6} max={1.6} step={0.05}
                  value={form.voice_pitch}
                  onChange={(event) => setForm({ ...form, voice_pitch: Number(event.target.value) })}
                  className="w-full"
                />
              </Field>
            </div>
            <div className="mt-4">
              <Field label="Custom avatar (optional)" hint="GLB URL with ARKit blendshapes">
                <input
                  value={form.avatar_glb}
                  onChange={(event) => setForm({ ...form, avatar_glb: event.target.value })}
                  className={clsx(inputClass, 'font-mono text-xs')}
                  placeholder="https://your-cdn/avatar.glb"
                />
              </Field>
              <p className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-relaxed text-gray-500">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" />
                Leave it empty to use the built-in metal host — zero downloads, works offline. A GLB without
                blendshapes still gets head tracking and gaze, but the mouth will not lip-sync.
              </p>
            </div>
          </Card>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-2 rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-140 hover:bg-gray-800 disabled:opacity-60"
            >
              <Save className="h-4 w-4" /> {saving ? 'Saving…' : editingId ? 'Update agent' : 'Save & get embed code'}
            </button>
            <button
              type="button"
              onClick={startNew}
              className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              <Plus className="h-4 w-4" /> New agent
            </button>
          </div>

          {status && (
            <p
              className={clsx(
                'rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed',
                status.kind === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-red-200 bg-red-50 text-red-800',
              )}
            >
              {status.text}
            </p>
          )}

          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-gray-900">
                <Code2 className="h-4 w-4 text-brand-500" /> Embed code
              </h2>
              <div className="flex items-center gap-2">
                <div className="flex rounded-lg border border-gray-200 bg-gray-50 p-0.5">
                  {(['iframe', 'script'] as const).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setTab(key)}
                      className={clsx(
                        'rounded-md px-2.5 py-1 text-xs font-medium transition',
                        tab === key ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800',
                      )}
                    >
                      {key === 'iframe' ? '<iframe>' : 'floating script'}
                    </button>
                  ))}
                </div>
                <CopyButton text={snippet} label="Copy" />
                {loadedPreset && (
                  <>
                    <button
                      type="button"
                      onClick={openEmbed}
                      className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 hover:text-gray-900"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> open
                    </button>
                    <CopyButton text={`${siteOrigin()}/widget/agent?p=${loadedPreset.token}`} label="Copy URL" />
                  </>
                )}
              </div>
            </div>
            <pre className="mt-3 max-h-56 overflow-auto rounded-xl bg-ink-900 p-4 font-mono text-[11px] leading-relaxed text-white/80 scrollbar-dark">
              {snippet}
            </pre>
          </Card>

          {presets.length > 0 && (
            <Card>
              <h2 className="font-display text-sm font-semibold text-gray-900">Your agents</h2>
              <div className="mt-3 divide-y divide-gray-100">
                {presets.map((preset) => (
                  <div key={preset.id} className="flex items-center gap-3 py-2.5">
                    <span className="h-6 w-6 shrink-0 rounded-full border-2 border-white shadow" style={{ background: preset.accent }} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-gray-900">{preset.name}</p>
                      <p className="truncate font-mono text-[10.5px] text-gray-400">
                        {preset.persona} · p={preset.token}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => edit(preset)}
                      className="flex items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50"
                    >
                      <Eye className="h-3.5 w-3.5" /> edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void remove(preset)}
                      aria-label={`Delete ${preset.name || 'this agent'}`}
                      className="grid h-9 w-9 place-items-center rounded-lg text-gray-400 transition-[background-color,color] duration-140 hover:bg-red-50 hover:text-red-600"
                      title="Delete this agent"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </form>

        {/* ----------------------------------------------------------- preview */}
        <div className="lg:sticky lg:top-6 lg:self-start">
          <AgentWidget
            key={`${previewKey}-${personaId}`}
            persona={persona}
            personas={personas}
            onPersonaChange={(id) => {
              setPersonaId(id);
              setPreviewKey((k) => k + 1);
            }}
            title={form.name || 'My agent'}
            subtitle={persona?.role}
            accent={accent}
            avatarGlb={form.avatar_glb.trim() || null}
            voice={{ lang: form.voice_lang, rate: Number(form.voice_rate), pitch: Number(form.voice_pitch) }}
            stub={Boolean(meta?.stub)}
            className="h-[min(640px,88vh)]"
          />
          <div className="mt-3 space-y-2 rounded-2xl border border-gray-200 bg-white p-4 text-xs leading-relaxed text-gray-600 shadow-sm">
            <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-gray-500">
              <Volume2 className="h-3.5 w-3.5" /> honest limits
            </p>
            {meta?.voice?.notes?.map((note) => (
              <p key={note} className="flex gap-2">
                <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-gray-300" />
                {note}
              </p>
            ))}
            <p className="flex gap-2">
              <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-gray-300" />
              Rate limit: {meta?.rate_limit_per_minute ?? 12} messages per minute per visitor. The 3D body itself is
              not limited — it costs your server nothing.
            </p>
            <p className="flex gap-2">
              <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-gray-300" />
              <Mic className="mt-[1px] h-3 w-3 shrink-0 text-gray-400" />
              Microphone input needs HTTPS and the visitor’s permission; the text box always works as a fallback.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AgentStudio;
