import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Film,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Trash2,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { apiError } from '../api/axios';
import Dialog from '../components/Dialog';
import { VideoJob, clipSrc, deleteRender, elapsedSeconds, fetchRenders, fetchVideoStats } from '../lib/video';

const STATUS_STYLES: Record<string, string> = {
  queued: 'bg-gray-100 text-gray-600',
  running: 'bg-brand-50 text-brand-700',
  succeeded: 'bg-emerald-50 text-emerald-700',
  failed: 'bg-red-50 text-red-700',
  cancelled: 'bg-amber-50 text-amber-700',
};

const VideoLibrary = () => {
  const navigate = useNavigate();
  const [jobs, setJobs] = useState<VideoJob[]>([]);
  const [stats, setStats] = useState<{ total_jobs: number; succeeded: number; clip_seconds: number; gpu_seconds: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<VideoJob | null>(null);
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const [list, st] = await Promise.all([fetchRenders(100), fetchVideoStats()]);
      setJobs(list);
      setStats(st);
      setError('');
    } catch (err) {
      setError(apiError(err, 'Could not load your clips.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  // Keep polling while anything is still in flight.
  useEffect(() => {
    const pending = jobs.some((j) => j.status === 'queued' || j.status === 'running');
    if (!pending) return;
    const t = window.setInterval(load, 4000);
    return () => window.clearInterval(t);
  }, [jobs]);

  const filtered = useMemo(() => {
    return jobs.filter((j) => {
      if (filter !== 'all' && j.status !== filter) return false;
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        j.subject.toLowerCase().includes(q) ||
        (j.title || '').toLowerCase().includes(q) ||
        (j.engine || '').toLowerCase().includes(q) ||
        (j.camera_move || '').toLowerCase().includes(q)
      );
    });
  }, [jobs, filter, query]);

  const remove = async (job: VideoJob) => {
    if (!window.confirm('Delete this render and its file?')) return;
    try {
      await deleteRender(job.id);
      setOpen(null);
      load();
    } catch (err) {
      setError(apiError(err, 'Delete failed.'));
    }
  };

  const reuse = (job: VideoJob) => {
    navigate('/app/studio', { state: { reuse: job } });
  };

  const totalClips = stats?.succeeded ?? 0;

  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display flex items-center gap-2 text-2xl font-bold text-gray-900">
            <Film className="h-6 w-6 text-brand-600" /> My clips
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Every render, with the settings that produced it. Finished MP4s are copied off the Space onto this
            server&apos;s disk — keep that directory on a volume or bucket so clips survive a redeploy.
          </p>
        </div>
        <Link
          to="/app/studio"
          className="flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"
        >
          <Wand2 className="h-4 w-4" /> New clip
        </Link>
      </div>

      {stats && (
        <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
          {[
            { label: 'Clips rendered', value: totalClips, icon: CheckCircle2 },
            { label: 'Screen time', value: `${(stats.clip_seconds || 0).toFixed(0)}s`, icon: Play },
            { label: 'GPU seconds used', value: `${(stats.gpu_seconds || 0).toFixed(0)}s`, icon: Zap },
            { label: 'Jobs total', value: stats.total_jobs, icon: Clock },
          ].map((s) => {
            const Icon = s.icon;
            return (
              <div key={s.label} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
                <Icon className="h-4 w-4 text-gray-400" />
                <p className="mt-2 text-2xl font-bold text-gray-900">{s.value}</p>
                <p className="text-xs text-gray-500">{s.label}</p>
              </div>
            );
          })}
        </div>
      )}

      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {error}
        </div>
      )}

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search briefs, engines, camera moves"
            className="w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
        </div>
        <div className="flex gap-1.5">
          {['all', 'succeeded', 'running', 'failed'].map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition-colors duration-140 ${
                filter === f ? 'bg-gray-900 text-white' : 'bg-white text-gray-600 border border-gray-200 hover:text-gray-900'
              }`}
            >
              {f}
            </button>
          ))}
          <button
            onClick={load}
            className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 hover:text-gray-900"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {loading ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-busy="true" aria-label="Loading clips">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
              <div className="sk aspect-video w-full" />
              <div className="space-y-2 p-4">
                <div className="sk h-4 w-2/3 rounded" />
                <div className="sk h-3 w-1/2 rounded" />
              </div>
            </div>
          ))}
          <p className="sr-only">Loading your clips…</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-14 text-center">
          <Film className="mx-auto h-8 w-8 text-gray-300" />
          <p className="mt-3 font-medium text-gray-700">No clips here yet</p>
          <p className="mt-1 text-sm text-gray-500">
            Head to the studio, pick a camera move and render your first shot — it costs nothing but GPU patience.
          </p>
          <Link
            to="/app/studio"
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"
          >
            <Wand2 className="h-4 w-4" /> Open the studio
          </Link>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((job) => {
            const src = clipSrc(job);
            return (
              <div key={job.id} className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
                <button
                  onClick={() => (job.status === 'succeeded' && src ? setOpen(job) : undefined)}
                  aria-label={`Open clip: ${job.subject}`}
                  className={`group relative block aspect-video w-full ${job.status === 'succeeded' ? 'bg-ink-900' : 'bg-gray-100'}`}
                >
                  {job.status === 'succeeded' && src ? (
                    <>
                      <video src={src} muted playsInline className="h-full w-full object-cover" />
                      <span className="absolute inset-0 grid place-items-center bg-black/0 transition-colors duration-140 group-hover:bg-black/25">
                        <span className="grid h-11 w-11 place-items-center rounded-full bg-white/90 text-gray-900 shadow">
                          <Play className="h-5 w-5" />
                        </span>
                      </span>
                    </>
                  ) : (
                    <span className="grid h-full place-items-center px-4 text-center">
                      {job.status === 'queued' || job.status === 'running' ? (
                        <span className="flex flex-col items-center gap-2 text-gray-500">
                          <Loader2 className="h-5 w-5 animate-spin" />
                          <span className="text-xs">{job.phase || 'queued'}</span>
                        </span>
                      ) : (
                        <span className="flex flex-col items-center gap-1.5 text-red-600">
                          <AlertTriangle className="h-5 w-5" />
                          <span className="max-w-[220px] text-xs leading-relaxed">
                            {(job.error_detail || 'render failed').split('\n')[0]}
                          </span>
                        </span>
                      )}
                    </span>
                  )}
                  <span className={`absolute left-2.5 top-2.5 rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${STATUS_STYLES[job.status]}`}>
                    {job.status}
                  </span>
                  {job.simulated && (
                    <span className="absolute right-2.5 top-2.5 rounded-md bg-amber-400/90 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase text-amber-950">
                      stub
                    </span>
                  )}
                </button>

                <div className="p-4">
                  <p className="line-clamp-2 text-sm font-medium text-gray-900">{job.subject}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {[job.engine, job.camera_move, job.aspect_ratio ? `${job.aspect_ratio}` : null, job.duration_seconds ? `${job.duration_seconds}s` : null]
                      .filter(Boolean)
                      .map((tag) => (
                        <span key={tag as string} className="rounded-md bg-gray-100 px-1.5 py-0.5 font-mono text-[10px] uppercase text-gray-500">
                          {tag}
                        </span>
                      ))}
                  </div>
                  <div className="mt-3 flex items-center justify-between">
                    <p className="text-[11px] text-gray-400">
                      {new Date(job.created_at).toLocaleString()} · {elapsedSeconds(job)}s
                    </p>
                    <div className="flex gap-1">
                      <button
                        onClick={() => reuse(job)}
                        aria-label="Reuse these settings"
                        title="Reuse these settings"
                        className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900"
                      >
                        <RefreshCw className="h-4 w-4" />
                      </button>
                      {src && job.status === 'succeeded' && (
                        <a
                          href={src}
                          download={`writeloop-${job.id}.mp4`}
                          title="Download"
                          className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900"
                        >
                          <Download className="h-4 w-4" />
                        </a>
                      )}
                      <button
                        onClick={() => remove(job)}
                        aria-label="Delete this clip"
                        title="Delete"
                        className="rounded-lg p-1.5 text-gray-500 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog
        open={!!open}
        onClose={() => setOpen(null)}
        label={open ? `Clip: ${open.subject}` : 'Clip'}
        className="w-full max-w-3xl overflow-hidden rounded-2xl bg-ink-900 shadow-2xl"
      >
        {open && (
          <div>
            <div className="flex items-center justify-between gap-3 px-4 py-2.5">
              <p className="truncate font-display text-sm font-semibold text-white">{open.subject}</p>
              <button
                onClick={() => setOpen(null)}
                aria-label="Close clip"
                className="grid h-9 w-9 place-items-center rounded-lg text-white/50 transition-[background-color,color] duration-140 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {clipSrc(open) ? (
              <video src={clipSrc(open)} controls autoPlay playsInline className="max-h-[65vh] w-full bg-black" />
            ) : (
              <div className="grid h-40 place-items-center bg-black px-6 text-center">
                <p className="text-sm text-white/55">
                  {open.simulated
                    ? 'Simulated run: the pipeline was exercised but no GPU was used, so there is no clip.'
                    : 'This clip is no longer stored on the server.'}
                </p>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 px-4 py-3">
              {clipSrc(open) && (
                <a
                  href={clipSrc(open)}
                  download={`writeloop-${open.id}.mp4`}
                  className="flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-gray-900"
                >
                  <Download className="h-4 w-4" /> Download
                </a>
              )}
              <button
                onClick={() => { reuse(open); setOpen(null); }}
                className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
              >
                <RefreshCw className="h-4 w-4" /> Reuse settings
              </button>
              <span className="osd ml-auto text-white/45">
                {open.engine} · {open.duration_seconds}s · {open.audio ? 'audio' : 'silent'}
                {open.gpu_seconds ? ` · ${open.gpu_seconds}s GPU` : ''}
              </span>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
};

export default VideoLibrary;
