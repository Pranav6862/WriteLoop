import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, Link } from 'react-router-dom';
import {
  AlertTriangle,
  Aperture,
  CheckCircle2,
  Check,
  ChevronRight,
  Clapperboard,
  Clock,
  Copy,
  Cpu,
  Download,
  Film,
  Image as ImageIcon,
  Info,
  Loader2,
  RefreshCw,
  Shuffle,
  Sparkles,
  Trash2,
  Upload,
  Video,
  Volume2,
  VolumeX,
  Wand2,
  Zap,
} from 'lucide-react';
import { apiError } from '../api/axios';
import { RollText } from '../components/Motion';
import {
  CatalogResponse,
  Engine,
  NamedOption,
  RenderMode,
  VideoJob,
  clipSrc,
  createRender,
  elapsedSeconds,
  fetchCatalog,
  fetchRender,
  fetchRenders,
  uploadFrame,
} from '../lib/video';

const IDEAS = [
  'a matte black sneaker floating above a white cyclorama, dust particles drifting through the light',
  'espresso pouring into a glass cup on a marble counter, steam curling in morning light',
  'a lone lighthouse in a storm, waves breaking against the rock, beam sweeping across the fog',
  'a vintage leather jacket on a mannequin in a neon-lit Tokyo alley, rain on the pavement',
  'a paper crane unfolding into a real crane in slow motion, warm studio light',
  'an astronaut walking alone across red dust under a pale sun, dust settling behind each step',
  'a chef tossing vegetables in a cast iron pan, flames leaping up in slow motion',
];

const RATIO_BOX: Record<string, string> = {
  '16:9': 'aspect-video',
  '9:16': 'aspect-[9/16]',
  '1:1': 'aspect-square',
  '4:5': 'aspect-[4/5]',
  '2.39:1': 'aspect-[2.39/1]',
};

type Phase = 'idle' | 'uploading' | 'submitting' | 'rendering' | 'done' | 'failed';

const Chip = ({
  active, children, onClick, title, disabled,
}: { active?: boolean; children: React.ReactNode; onClick: () => void; title?: string; disabled?: boolean }) => (
  <button
    type="button"
    title={title}
    disabled={disabled}
    onClick={onClick}
    className={`rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium transition-[background-color,border-color,color] duration-140 ${
      active
        ? 'border-brand-400 bg-brand-500/15 text-brand-800 shadow-[0_0_0_1px_rgba(89,139,255,0.35)]'
        : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:text-gray-900'
    } ${disabled ? 'cursor-not-allowed opacity-40 hover:border-gray-200' : ''}`}
  >
    {children}
  </button>
);

const Field = ({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) => (
  <div>
    <div className="mb-2 flex items-baseline justify-between gap-3">
      <label className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">{label}</label>
      {hint && <span className="text-[11px] text-gray-400">{hint}</span>}
    </div>
    {children}
  </div>
);

const VideoStudio = () => {
  const location = useLocation() as { state?: { reuse?: Partial<VideoJob> } };
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [catalogError, setCatalogError] = useState('');

  const [subject, setSubject] = useState('');
  const [mode, setMode] = useState<RenderMode>('text-to-video');
  const [engineId, setEngineId] = useState<string>('ltx-2');
  const [cameraMove, setCameraMove] = useState<string | null>('slow_push_in');
  const [look, setLook] = useState<string | null>('cinematic_kodak');
  const [lens, setLens] = useState<string | null>('classic_35');
  const [motion, setMotion] = useState<string>('natural');
  const [lock, setLock] = useState<string | null>(null);
  const [aspect, setAspect] = useState('16:9');
  const [duration, setDuration] = useState(5);
  const [audio, setAudio] = useState(true);
  const [seed, setSeed] = useState<string>('');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [asset, setAsset] = useState<{ id: number; url: string; filename: string } | null>(null);
  const [job, setJob] = useState<VideoJob | null>(null);
  const [recent, setRecent] = useState<VideoJob[]>([]);
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const pollRef = useRef<number | null>(null);

  // Shared GPUs report progress in jumps and can dip. A bar that slides
  // backwards looks like a bug, so the displayed value only ever grows — and it
  // resets when a new render starts.
  const [seenProgress, setSeenProgress] = useState(0.06);
  const jobIdRef = useRef<number | null>(null);
  useEffect(() => {
    const p = job?.progress ?? 0;
    if (!job) {
      setSeenProgress(0.06);
      jobIdRef.current = null;
      return;
    }
    if (jobIdRef.current !== job.id) {
      jobIdRef.current = job.id;
      setSeenProgress(Math.max(0.06, p));
      return;
    }
    setSeenProgress((prev) => (p > prev ? p : prev));
  }, [job]);

  /* ------------------------------------------------------------- bootstrap */
  useEffect(() => {
    fetchCatalog()
      .then(setCatalog)
      .catch((err) => setCatalogError(apiError(err, 'Could not load the studio catalogue.')));
    fetchRenders(6).then(setRecent).catch(() => undefined);
  }, []);

  // Coming from the library with "reuse settings".
  useEffect(() => {
    const r = location.state?.reuse;
    if (!r) return;
    setSubject(r.subject || '');
    setMode(r.mode === 'image-to-video' && r.subject ? 'image-to-video' : r.mode || 'text-to-video');
    setEngineId(r.engine || 'ltx-2');
    setCameraMove(r.camera_move ?? null);
    setLook(r.look ?? null);
    setLens(r.lens ?? null);
    setMotion(r.motion || 'natural');
    setAspect(r.aspect_ratio || '16:9');
    setDuration(r.duration_seconds || 5);
    setAudio(!!r.audio);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [location.state]);

  const engine: Engine | undefined = useMemo(
    () => catalog?.engines.find((e) => e.id === engineId) ?? catalog?.engines[0],
    [catalog, engineId],
  );

  // Keep duration/audio inside the chosen engine's real limits.
  useEffect(() => {
    if (!engine) return;
    setDuration((d) => Math.min(engine.max_duration, Math.max(engine.min_duration, d)));
    if (!engine.respects_aspect_ratio && aspect !== '16:9') setAspect('16:9');
    if (!engine.audio && audio) setAudio(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine?.id]);

  /* ------------------------------------------------------------- polling */
  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => () => stopPolling(), [stopPolling]);

  useEffect(() => {
    if (phase !== 'rendering' || !job) return;
    pollRef.current = window.setInterval(async () => {
      try {
        const next = await fetchRender(job.id);
        setJob(next);
        if (next.status === 'succeeded') {
          stopPolling();
          setPhase('done');
          fetchRenders(6).then(setRecent).catch(() => undefined);
        } else if (next.status === 'failed' || next.status === 'cancelled') {
          stopPolling();
          setPhase('failed');
          setError(next.error_detail || 'The render did not complete.');
          fetchRenders(6).then(setRecent).catch(() => undefined);
        }
      } catch (err) {
        stopPolling();
        setPhase('failed');
        setError(apiError(err, 'Lost contact with the render job.'));
      }
    }, 2500);
    return () => stopPolling();
  }, [phase, job, stopPolling]);

  /* ------------------------------------------------------------- actions */
  const handleUpload = async (file?: File | null) => {
    if (!file) return;
    setPhase('uploading');
    setError('');
    try {
      const uploaded = await uploadFrame(file);
      setAsset(uploaded);
      setMode('image-to-video');
      setPhase(job ? 'rendering' : 'idle');
    } catch (err) {
      setError(apiError(err, 'Upload failed.'));
      setPhase('idle');
    }
  };

  const generate = async () => {
    if (subject.trim().length < 3) {
      setError('Describe the shot in a sentence first.');
      return;
    }
    setError('');
    setJob(null);
    setPhase('submitting');
    try {
      const created = await createRender({
        subject: subject.trim(),
        title: subject.trim().slice(0, 60),
        mode: asset ? 'image-to-video' : mode,
        engine: engineId,
        camera_move: cameraMove,
        look,
        lens,
        motion,
        lock,
        aspect_ratio: aspect,
        duration_seconds: duration,
        audio,
        seed: seed.trim() ? Number(seed.trim()) : null,
        asset_id: asset?.id ?? null,
      });
      setJob(created);
      setPhase('rendering');
    } catch (err) {
      setPhase('idle');
      setError(apiError(err, 'The studio refused the request.'));
    }
  };

  const copyPrompt = async () => {
    if (!job?.prompt) return;
    await navigator.clipboard.writeText(job.prompt);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  /* ------------------------------------------------------------- derived */
  const moves = catalog?.catalog.camera_moves ?? [];
  const grouped = useMemo(() => {
    const out: Record<string, NamedOption[]> = {};
    moves.forEach((m) => {
      const g = m.group || 'Other';
      (out[g] ||= []).push(m);
    });
    return out;
  }, [moves]);

  const estimatedGpu = useMemo(() => {
    if (!engine) return 0;
    if (engine.id === 'wan-2.2') return Math.round(20 + (6) * 4.5);
    return Math.min(300, Math.round(40 + duration * engine.fps * 0.35));
  }, [engine, duration]);

  const dailyBudgetSeconds = catalog?.quota.configured_token ? 5 * 60 : 2 * 60;
  const budgetPct = Math.min(100, Math.round((estimatedGpu / dailyBudgetSeconds) * 100));
  const activeMove = moves.find((m) => m.id === cameraMove);
  const activeLook = (catalog?.catalog.looks ?? []).find((l) => l.id === look);
  const activeLens = (catalog?.catalog.lenses ?? []).find((l) => l.id === lens);
  const busyPhase = phase === 'submitting' || phase === 'rendering' || phase === 'uploading';
  const src = clipSrc(job);

  /* ------------------------------------------------------------- render UI */
  if (catalogError) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-red-200 bg-red-50 p-6 text-red-800">
        <AlertTriangle className="mb-2 h-5 w-5" />
        <p className="font-semibold">The video studio could not start</p>
        <p className="mt-1 text-sm">{catalogError}</p>
        <p className="mt-3 text-sm text-red-700/80">
          Check that the backend is running and that <code className="font-mono">VIDEO_ENABLED=true</code> in{' '}
          <code className="font-mono">backend/.env</code>.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1500px]">
      {/* header */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-neon-violet text-white">
              <Clapperboard className="h-5 w-5" />
            </span>
            <h1 className="font-display text-2xl font-bold text-gray-900">Video Studio</h1>
          </div>
          <p className="mt-1.5 text-sm text-gray-500">
            Direct a shot. It renders on open models running on Hugging Face&apos;s free ZeroGPU — no credits involved.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {catalog && (
            <span
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${
                catalog.quota.configured_token ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
              }`}
              title={
                catalog.quota.configured_token
                  ? 'HF_TOKEN is set on the server: 5 GPU-min/day of your own free quota.'
                  : 'No HF_TOKEN on the server: renders use the shared anonymous 2 GPU-min/day.'
              }
            >
              <Cpu className="h-3.5 w-3.5" />
              {catalog.quota.configured_token ? 'Free HF account quota' : 'Anonymous quota (2 min/day)'}
            </span>
          )}
          <Link
            to="/app/videos"
            className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 hover:text-gray-900"
          >
            <Film className="h-3.5 w-3.5" /> My clips
          </Link>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-12">
        {/* ------------------------------------------------------ brief panel */}
        <div className="space-y-5 xl:col-span-7">
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">The shot</label>
              <button
                type="button"
                onClick={() => setSubject(IDEAS[Math.floor(Math.random() * IDEAS.length)])}
                className="flex items-center gap-1.5 text-xs font-medium text-brand-600 hover:text-brand-700"
              >
                <Shuffle className="h-3.5 w-3.5" /> Surprise me
              </button>
            </div>
            <textarea
              rows={3}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="a matte black sneaker rotating above a white cyclorama, dust drifting through the light"
              className="block w-full resize-none rounded-xl border border-gray-300 px-3.5 py-3 text-[15px] leading-relaxed shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />

            {/* mode + engine */}
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Mode">
                <div className="flex gap-2">
                  {(['text-to-video', 'image-to-video'] as RenderMode[]).map((m) => (
                    <Chip key={m} active={mode === m} onClick={() => setMode(m)} disabled={m === 'image-to-video' && !asset}>
                      <span className="flex items-center gap-1.5">
                        {m === 'text-to-video' ? <Wand2 className="h-3.5 w-3.5" /> : <ImageIcon className="h-3.5 w-3.5" />}
                        {m === 'text-to-video' ? 'From text' : 'From a still'}
                      </span>
                    </Chip>
                  ))}
                </div>
              </Field>

              <Field label="Engine" hint={engine ? `${engine.stage.toLowerCase()}` : ''}>
                <div className="flex gap-2">
                  {(catalog?.engines ?? []).map((e) => (
                    <Chip
                      key={e.id}
                      active={engineId === e.id}
                      onClick={() => setEngineId(e.id)}
                      disabled={e.modes.indexOf(mode) === -1 || !e.online}
                      title={e.quota_note || ''}
                    >
                      <span className="flex items-center gap-1.5">
                        <span className={`h-1.5 w-1.5 rounded-full ${e.online ? 'bg-emerald-500' : 'bg-gray-300'}`} />
                        {e.label}
                      </span>
                    </Chip>
                  ))}
                </div>
              </Field>
            </div>

            {/* first frame */}
            <div className="mt-4">
              <Field label="First frame" hint="optional · PNG/JPEG ≤ 8 MB">
                <div className="flex items-center gap-3">
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-gray-300 px-3 py-2 text-xs font-medium text-gray-600 hover:border-brand-400 hover:text-brand-700">
                    <Upload className="h-4 w-4" />
                    {phase === 'uploading' ? 'Uploading…' : asset ? 'Replace image' : 'Upload a still'}
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => handleUpload(e.target.files?.[0])} />
                  </label>
                  {asset ? (
                    <div className="flex items-center gap-2 rounded-lg bg-gray-50 py-1.5 pl-1.5 pr-3">
                      <img src={asset.url} alt="first frame" className="h-9 w-9 rounded object-cover" />
                      <span className="max-w-[140px] truncate text-xs text-gray-600">{asset.filename}</span>
                      <button
                        onClick={() => { setAsset(null); setMode('text-to-video'); }}
                        className="grid h-9 w-9 place-items-center rounded text-gray-400 transition-colors duration-140 hover:text-red-600"
                        aria-label="Remove the uploaded frame"
                        title="Remove"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-gray-400">
                      Without a frame, only LTX-2 can render — Wan 2.2 animates an existing still.
                    </p>
                  )}
                </div>
              </Field>
            </div>
          </div>

          {/* ------------------------------------------------ director panel */}
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center gap-2">
              <Aperture className="h-4 w-4 text-brand-600" />
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-gray-700">Director</h2>
              <span className="text-xs text-gray-400">— what the model is told to do with the camera</span>
            </div>

            <div className="space-y-5">
              <Field label="Camera move" hint={activeMove ? activeMove.group : 'none'}>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {Object.entries(grouped).map(([group, items]) => (
                    <div key={group} className="rounded-xl bg-gray-50/70 p-2.5">
                      <p className="mb-1.5 font-mono text-[10px] uppercase tracking-widest text-gray-400">{group}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {items.map((m) => (
                          <Chip key={m.id} active={cameraMove === m.id} onClick={() => setCameraMove(cameraMove === m.id ? null : m.id)} title={m.use}>
                            {m.label}
                          </Chip>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </Field>

              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Look / grade">
                  <select
                    value={look ?? ''}
                    onChange={(e) => setLook(e.target.value || null)}
                    className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
                  >
                    <option value="">No grade specified</option>
                    {(catalog?.catalog.looks ?? []).map((l) => (
                      <option key={l.id} value={l.id}>{l.label}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Lens">
                  <select
                    value={lens ?? ''}
                    onChange={(e) => setLens(e.target.value || null)}
                    className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
                  >
                    <option value="">No lens specified</option>
                    {(catalog?.catalog.lenses ?? []).map((l) => (
                      <option key={l.id} value={l.id}>{l.label}</option>
                    ))}
                  </select>
                </Field>
              </div>

              <Field label="Motion energy">
                <div className="flex flex-wrap gap-2">
                  {(catalog?.catalog.motions ?? []).map((m) => (
                    <Chip key={m.id} active={motion === m.id} onClick={() => setMotion(m.id)}>{m.label}</Chip>
                  ))}
                </div>
              </Field>

              <div className="grid gap-5 sm:grid-cols-2">
                <Field
                  label="Aspect ratio"
                  hint={engine && !engine.respects_aspect_ratio ? 'follows your image' : undefined}
                >
                  <div className="flex flex-wrap gap-2">
                    {(catalog?.catalog.aspect_ratios ?? []).map((r) => (
                      <Chip
                        key={r.id}
                        active={aspect === r.id}
                        onClick={() => setAspect(r.id)}
                        disabled={!!engine && !engine.respects_aspect_ratio}
                        title={r.use}
                      >
                        {r.id}
                      </Chip>
                    ))}
                  </div>
                </Field>

                <Field label="Identity lock" hint="image-to-video">
                  <select
                    value={lock ?? ''}
                    onChange={(e) => setLock(e.target.value || null)}
                    className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
                  >
                    <option value="">No lock</option>
                    {(catalog?.catalog.locks ?? []).map((l) => (
                      <option key={l.id} value={l.id}>{l.label}</option>
                    ))}
                  </select>
                </Field>
              </div>

              <Field label="Clip length" hint={engine ? `${engine.min_duration}–${engine.max_duration}s · ${engine.fps} fps` : ''}>
                <div className="flex items-center gap-4">
                  <input
                    type="range"
                    min={engine?.min_duration ?? 1}
                    max={engine?.max_duration ?? 10}
                    step={0.5}
                    value={duration}
                    onChange={(e) => setDuration(Number(e.target.value))}
                    className="h-2 w-full cursor-pointer appearance-none rounded-full bg-gray-200"
                  />
                  <span className="w-16 shrink-0 rounded-lg bg-gray-100 px-2 py-1 text-center font-mono text-sm text-gray-700">
                    {duration}s
                  </span>
                </div>
              </Field>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => engine?.audio && setAudio(!audio)}
                  disabled={!engine?.audio}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors duration-140 ${
                    audio && engine?.audio ? 'bg-brand-50 text-brand-700' : 'bg-gray-100 text-gray-500'
                  } ${!engine?.audio ? 'cursor-not-allowed opacity-50' : ''}`}
                  title={engine?.audio ? 'LTX-2 renders picture and sound together' : 'This engine renders silent video'}
                >
                  {audio && engine?.audio ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                  {engine?.audio ? (audio ? 'Native audio on' : 'Silent') : 'Silent engine'}
                </button>

                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-800"
                >
                  <ChevronRight className={`h-3.5 w-3.5 transition-transform ${showAdvanced ? 'rotate-90' : ''}`} />
                  Advanced
                </button>

                {showAdvanced && (
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      value={seed}
                      placeholder="seed (random)"
                      onChange={(e) => setSeed(e.target.value)}
                      className="w-40 rounded-lg border border-gray-300 px-2.5 py-1.5 font-mono text-xs focus:border-brand-500 focus:outline-none"
                    />
                    {engine?.id === 'wan-2.2' && (
                      <span className="text-xs text-gray-400">steps fixed to the 4–12 Lightning-LoRA sweet spot</span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ------------------------------------------------------ cost + CTA */}
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <span className={`mt-0.5 grid h-8 w-8 place-items-center rounded-lg ${budgetPct > 70 ? 'bg-amber-50 text-amber-600' : 'bg-brand-50 text-brand-600'}`}>
                  <Zap className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-gray-900">
                    ~{estimatedGpu}s of the free daily GPU allowance
                  </p>
                  <p className="text-xs text-gray-500">
                    {catalog?.quota.configured_token
                      ? 'Your free Hugging Face account gets 5 GPU-min/day; resets 24h after first use.'
                      : 'Anonymous use gets 2 GPU-min/day. A free HF token on the server raises it to 5.'}
                  </p>
                  <div className="mt-2 h-1.5 w-56 overflow-hidden rounded-full bg-gray-100">
                    <div
                      className={`h-full rounded-full ${budgetPct > 70 ? 'bg-amber-500' : 'bg-brand-500'}`}
                      style={{ width: `${budgetPct}%` }}
                    />
                  </div>
                </div>
              </div>

              <button
                onClick={generate}
                disabled={busyPhase}
                className="flex items-center gap-2 rounded-xl bg-brand-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition-[background-color,transform] duration-140 ease-soft hover:bg-brand-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busyPhase ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                {busyPhase ? 'Rendering…' : 'Generate clip'}
              </button>
            </div>

            {error && (
              <div className="mt-4 flex gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="whitespace-pre-wrap">{error}</div>
              </div>
            )}

            {job?.settings_snapshot?.warnings && job.settings_snapshot.warnings.length > 0 && (
              <div className="mt-4 space-y-1.5 rounded-xl bg-amber-50 p-3.5 text-xs text-amber-800">
                {job.settings_snapshot.warnings.map((w) => (
                  <p key={w} className="flex gap-2"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {w}</p>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* --------------------------------------------------------- monitor */}
        <div className="space-y-5 xl:col-span-5">
          <div className="overflow-hidden rounded-2xl border border-gray-900/10 bg-ink-900 shadow-monitor">
            <div className="flex items-center justify-between border-b border-white/5 px-4 py-2.5">
              <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-widest text-white/45">
                <Video className="h-3.5 w-3.5" /> monitor
              </p>
              {job && (
                <p className="flex items-center gap-1.5 font-mono text-[11px] text-white/45">
                  <Clock className="h-3.5 w-3.5" /> {elapsedSeconds(job)}s
                </p>
              )}
            </div>

            <div className={`relative ${RATIO_BOX[job?.aspect_ratio || aspect] || 'aspect-video'} bg-ink-950`}>
              {src && job?.status === 'succeeded' ? (
                <video src={src} controls autoPlay={false} playsInline className="clip-in absolute inset-0 h-full w-full object-contain" />
              ) : job?.status === 'succeeded' && job.simulated ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
                  <CheckCircle2 className="h-8 w-8 text-emerald-400" />
                  <p className="font-display text-sm font-semibold text-white">Pipeline verified — no pixels</p>
                  <p className="max-w-sm text-xs leading-relaxed text-white/55">
                    The brief was directed, queued, rendered and stored end to end, but this server has{' '}
                    <code className="rounded bg-white/10 px-1 font-mono">VIDEO_STUB=true</code> set, so it never called
                    the Hugging Face Space. Clear that flag (and set <code className="rounded bg-white/10 px-1 font-mono">HF_TOKEN</code>)
                    and this frame plays a real clip.
                  </p>
                </div>
              ) : phase === 'rendering' && job ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-6 text-center">
                  <div className="absolute inset-0 animate-kenburns bg-[radial-gradient(circle_at_30%_30%,rgba(53,99,255,0.35),transparent_55%),radial-gradient(circle_at_70%_70%,rgba(139,92,246,0.28),transparent_55%)]" />
                  <div className="relative">
                    <Loader2 className="h-9 w-9 animate-spin text-brand-300" />
                  </div>
                  <div className="relative w-full max-w-xs">
                    {/* the label rolls once per change, so the new stage is noticed */}
                    <p className="osd text-white/60" aria-live="polite">
                      <RollText key={job.phase || 'queued'}>{job.phase || 'queued'}</RollText>
                    </p>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                      {/* scaleX, not width: this polls every 2s and must not relayout */}
                      <div
                        className="h-full w-full origin-left rounded-full bg-gradient-to-r from-brand-400 to-neon-cyan transition-transform duration-560 ease-soft"
                        style={{ transform: `scaleX(${Math.min(1, Math.max(0.06, seenProgress))})` }}
                      />
                    </div>
                    <p className="mt-3 text-xs text-white/45">
                      {job.engine} on {job.space_id} — queued behind other users on a shared free GPU. This is normal.
                    </p>
                  </div>
                </div>
              ) : phase === 'failed' ? (
                <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
                  <AlertTriangle className="h-8 w-8 text-amber-400" />
                  <p className="font-display text-sm font-semibold text-white">
                    {job?.error_code === 'quota' ? 'Free GPU allowance used up' : 'That render did not come back'}
                  </p>
                  <p className="max-w-sm whitespace-pre-wrap text-xs leading-relaxed text-white/55">
                    {job?.error_detail || error}
                  </p>
                  <button
                    onClick={generate}
                    className="mt-1 flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Try again
                  </button>
                </div>
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
                  <div className="pointer-events-none absolute inset-[7%] rounded-xl border border-dashed border-white/12" />
                  <Film className="h-8 w-8 text-white/20" />
                  <p className="font-display text-sm font-medium text-white/70">Your clip lands here</p>
                  <p className="max-w-xs text-xs leading-relaxed text-white/40">
                    Pick a camera move, describe the shot, hit generate. Queue + GPU is usually 1–3 minutes on the
                    free pool.
                  </p>
                </div>
              )}

              {job?.simulated && job.status === 'succeeded' && (
                <div className="absolute left-3 top-3 rounded-md bg-amber-400/90 px-2 py-1 font-mono text-[10px] font-semibold uppercase text-amber-950">
                  stub mode · no real render
                </div>
              )}
            </div>

            {job && (
              <div className="grid grid-cols-3 divide-x divide-white/5 border-t border-white/5 text-center">
                {[
                  ['engine', job.engine ?? '—'],
                  ['output', job.width && job.height ? `${job.width}×${job.height}` : `${job.duration_seconds}s clip`],
                  ['gpu time', job.gpu_seconds ? `${job.gpu_seconds}s` : job.queue_seconds ? `queued ${job.queue_seconds}s` : '—'],
                ].map(([k, v]) => (
                  <div key={k as string} className="px-2 py-2.5">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-white/35">{k}</p>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-white/75">{v}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* result actions */}
          {job?.status === 'succeeded' && (
            <div className="flex flex-wrap gap-2">
              {src && !job.simulated && (
                <a
                  href={src}
                  download={`writeloop-${job.id}.mp4`}
                  className="flex items-center gap-1.5 rounded-lg bg-gray-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-black"
                >
                  <Download className="h-4 w-4" /> Download MP4
                </a>
              )}
              <button
                onClick={copyPrompt}
                className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Copied' : 'Copy final prompt'}
              </button>
              <button
                onClick={generate}
                className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
              >
                <RefreshCw className="h-4 w-4" /> Re-render
              </button>
              <Link
                to="/app/generate"
                className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
              >
                <Sparkles className="h-4 w-4" /> Write the caption
              </Link>
            </div>
          )}

          {/* director breakdown */}
          {(job?.prompt || subject) && (
            <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
              <div className="mb-3 flex items-center gap-2">
                <Wand2 className="h-4 w-4 text-brand-600" />
                <h3 className="text-sm font-semibold text-gray-900">What the Director wrote</h3>
              </div>
              <div className="mb-3 flex flex-wrap gap-1.5">
                {[activeMove?.label, activeLook?.label, activeLens?.label, `${duration}s`, aspect, audio ? 'audio' : 'silent']
                  .filter(Boolean)
                  .map((tag) => (
                    <span key={tag as string} className="rounded-md bg-gray-100 px-2 py-1 font-mono text-[10px] uppercase tracking-wide text-gray-600">
                      {tag}
                    </span>
                  ))}
              </div>
              <p className="max-h-52 overflow-y-auto whitespace-pre-wrap rounded-xl bg-gray-50 p-3.5 text-[13px] leading-relaxed text-gray-700 scrollbar-thin">
                {job?.prompt || 'Type a shot description and the full prompt the model will receive appears here.'}
              </p>
              <p className="mt-2 text-[11px] text-gray-400">
                This is exactly what gets sent to the Space — subject, camera path, energy, lens, grade, physics
                and audio cues, in that order.
              </p>
            </div>
          )}

          {/* quota explainer */}
          {catalog && (
            <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
              <h3 className="text-sm font-semibold text-gray-900">Why the free tier is metered</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-gray-500">{catalog.quota.notes[0]}</p>
              <ul className="mt-3 space-y-2">
                {catalog.quota.tiers.map((t) => (
                  <li key={t.tier} className="flex items-center justify-between text-xs">
                    <span className="text-gray-600">{t.tier}</span>
                    <span className="font-mono text-gray-900">{t.gpu_minutes_per_day} min/day</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-[11px] leading-relaxed text-gray-400">{catalog.quota.notes[1]}</p>
            </div>
          )}

          {/* recent */}
          {recent.length > 0 && (
            <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-gray-900">Recent renders</h3>
                <Link to="/app/videos" className="text-xs font-medium text-brand-600 hover:text-brand-700">
                  View all
                </Link>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {recent.slice(0, 6).map((r) => (
                  <Link
                    key={r.id}
                    to="/app/videos"
                    className={`group relative aspect-video overflow-hidden rounded-lg ${
                      r.status === 'succeeded' ? 'bg-ink-800' : 'bg-gray-100'
                    }`}
                    title={r.subject}
                  >
                    {r.status === 'succeeded' && clipSrc(r) ? (
                      <video src={clipSrc(r)} muted playsInline className="h-full w-full object-cover" />
                    ) : (
                      <span className="grid h-full place-items-center text-[10px] font-medium capitalize text-gray-500">
                        {r.status}
                      </span>
                    )}
                    <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/70 to-transparent px-1.5 py-1 text-[10px] text-white">
                      {r.subject.slice(0, 24)}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default VideoStudio;
