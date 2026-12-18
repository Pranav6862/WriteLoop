import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/axios';
import {
  Aperture,
  ArrowRight,
  BarChart3,
  Clapperboard,
  Clock,
  Film,
  MessageSquareText,
  PenTool,
  Play,
  Sparkles,
  Video,
  Wand2,
  Zap,
} from 'lucide-react';
import { VideoJob, clipSrc, fetchRenders } from '../lib/video';

interface Overview {
  total_generations: number;
  total_tokens: number;
  recent_activity: { id: number; category: string; title: string; generated_text: string; created_at: string }[];
  total_videos: number;
  videos_succeeded: number;
  videos_rendered_seconds: number;
  videos_gpu_seconds: number;
  videos_in_queue_seconds: number;
  recent_videos: VideoJob[];
}

const QUICK_MOVES = [
  { id: 'slow_push_in', label: 'Slow Push In', glyph: '→' },
  { id: 'crash_zoom_in', label: 'Crash Zoom', glyph: '⤺' },
  { id: 'orbit_360', label: '360 Orbit', glyph: '◎' },
  { id: 'fpv_drone_pass', label: 'FPV Pass', glyph: '✈' },
  { id: 'dolly_zoom_vertigo', label: 'Vertigo', glyph: '◈' },
  { id: 'hyperlapse', label: 'Hyperlapse', glyph: '⧗' },
];

const Dashboard = () => {
  const [data, setData] = useState<Overview | null>(null);
  const [recent, setRecent] = useState<VideoJob[]>([]);

  useEffect(() => {
    api.get<Overview>('/analytics/').then((res) => setData(res.data)).catch(console.error);
    fetchRenders(8).then(setRecent).catch(() => undefined);
  }, []);

  if (!data) {
    return (
      <div className="animate-pulse space-y-6">
        <div className="h-32 rounded-2xl bg-gray-200" />
        <div className="grid gap-5 md:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <div key={i} className="h-28 rounded-2xl bg-gray-200" />)}
        </div>
        <div className="h-64 rounded-2xl bg-gray-200" />
      </div>
    );
  }

  const videos = data.recent_videos?.length ? data.recent_videos : recent;
  const successRate = data.total_videos ? Math.round((data.videos_succeeded / data.total_videos) * 100) : 0;

  return (
    <div className="mx-auto max-w-7xl">
      {/* --------------------------------------------------------- headline */}
      <div className="stage grain relative mb-7 overflow-hidden rounded-3xl px-6 py-8 sm:px-9 sm:py-10">
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-brand-200/80">
              WriteLoop studio
            </p>
            <h1 className="font-display mt-3 text-3xl font-bold leading-tight text-white sm:text-4xl">
              What are you shooting today?
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-white/60">
              One line of description plus a camera move is enough. WriteLoop writes the shot prompt and sends it to an
              open video model on Hugging Face&apos;s free GPUs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to="/app/studio"
              className="flex items-center gap-2 rounded-xl bg-white px-5 py-3.5 text-sm font-semibold text-ink-950 transition-colors duration-140 hover:bg-brand-100"
            >
              <Wand2 className="h-[18px] w-[18px]" /> New clip <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/app/agent"
              className="flex items-center gap-2 rounded-xl hairline glass px-5 py-3.5 text-sm font-semibold text-white/85 transition-colors duration-140 hover:bg-white/10"
            >
              <MessageSquareText className="h-[18px] w-[18px]" /> 3D agent for my site
            </Link>
          </div>
        </div>

        <div className="relative mt-7 flex flex-wrap gap-2">
          <span className="self-center font-mono text-[10px] uppercase tracking-wider text-white/35">Start from a move</span>
          {QUICK_MOVES.map((m) => (
            <Link
              key={m.id}
              to="/app/studio"
              className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1.5 text-xs font-medium text-white/75 transition-[border-color,color] duration-140 hover:border-white/25 hover:text-white"
            >
              <span className="text-white/40">{m.glyph}</span> {m.label}
            </Link>
          ))}
        </div>
      </div>

      {/* ------------------------------------------------------------ stats */}
      <div className="mb-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          icon={Film}
          label="Clips rendered"
          value={String(data.videos_succeeded)}
          sub={data.total_videos ? `${successRate}% of ${data.total_videos} jobs succeeded` : 'nothing yet — go render one'}
          tone="brand"
        />
        <Stat
          icon={Play}
          label="Screen time made"
          value={`${data.videos_rendered_seconds.toFixed(0)}s`}
          sub="length of your finished clips"
          tone="violet"
        />
        <Stat
          icon={Zap}
          label="Free GPU used"
          value={`${data.videos_gpu_seconds.toFixed(0)}s`}
          sub={
            data.videos_in_queue_seconds
              ? `${data.videos_in_queue_seconds.toFixed(0)}s more spent waiting in queue`
              : 'no paid compute involved'
          }
          tone="cyan"
        />
        <Stat
          icon={PenTool}
          label="Words written"
          value={String(data.total_generations)}
          sub={`${data.total_tokens.toLocaleString()} tokens · scripts, emails, captions`}
          tone="gray"
        />
      </div>

      {/* ----------------------------------------------------------- videos */}
      <section className="mb-7">
        <div className="mb-3.5 flex items-center justify-between">
          <h2 className="font-display flex items-center gap-2 text-lg font-bold text-gray-900">
            <Video className="h-5 w-5 text-gray-400" /> Recent renders
          </h2>
          <Link to="/app/videos" className="flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700">
            My clips <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {videos.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {videos.slice(0, 4).map((job) => (
              <Link
                key={job.id}
                to="/app/videos"
                className="group overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition-shadow duration-240 ease-soft hover:shadow-md"
              >
                <div className={`relative aspect-video ${job.status === 'succeeded' ? 'bg-ink-900' : 'bg-gray-100'}`}>
                  {job.status === 'succeeded' && clipSrc(job) ? (
                    <video src={clipSrc(job)} muted playsInline className="h-full w-full object-cover" />
                  ) : (
                    <div className="grid h-full place-items-center">
                      <span className="flex items-center gap-1.5 text-xs font-medium capitalize text-gray-500">
                        <Aperture className={`h-4 w-4 ${job.status === 'running' ? 'animate-spin' : ''}`} />
                        {job.phase || job.status}
                      </span>
                    </div>
                  )}
                  <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wide text-white/80">
                    {job.engine}
                  </span>
                </div>
                <div className="p-3.5">
                  <p className="line-clamp-2 text-sm font-medium text-gray-900">{job.subject}</p>
                  <p className="mt-1.5 flex items-center gap-1 text-[11px] text-gray-400">
                    <Clock className="h-3 w-3" />
                    {new Date(job.created_at).toLocaleString()}
                    {job.duration_seconds ? ` · ${job.duration_seconds}s` : ''}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-10 text-center">
            <Clapperboard className="mx-auto h-7 w-7 text-gray-300" />
            <p className="mt-3 text-sm font-medium text-gray-700">No renders yet</p>
            <p className="mx-auto mt-1 max-w-sm text-sm text-gray-500">
              Your first clip needs roughly 40–90 seconds of shared GPU. It costs nothing but a couple of minutes of
              patience.
            </p>
            <Link
              to="/app/studio"
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"
            >
              <Wand2 className="h-4 w-4" /> Open the studio
            </Link>
          </div>
        )}
      </section>

      {/* ------------------------------------------------------------ words */}
      <section className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="mb-3.5 flex items-center justify-between">
            <h2 className="font-display flex items-center gap-2 text-base font-bold text-gray-900">
              <PenTool className="h-4 w-4 text-gray-400" /> Latest writing
            </h2>
            <Link to="/app/history" className="text-sm font-medium text-brand-600 hover:text-brand-700">All</Link>
          </div>
          {data.recent_activity.length > 0 ? (
            <ul className="divide-y divide-gray-100">
              {data.recent_activity.slice(0, 3).map((item) => (
                <li key={item.id} className="py-3 first:pt-0 last:pb-0">
                  <span className="inline-flex rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-gray-600">
                    {item.category}
                  </span>
                  <p className="mt-1.5 text-sm font-semibold text-gray-900">{item.title}</p>
                  <p className="mt-0.5 line-clamp-1 text-sm text-gray-500">{item.generated_text}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-gray-500">
              Scripts and emails live here once you use the{' '}
              <Link to="/app/generate" className="text-brand-600 hover:underline">Writer</Link>.
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="font-display flex items-center gap-2 text-base font-bold text-gray-900">
            <BarChart3 className="h-4 w-4 text-gray-400" /> How the free tier works
          </h2>
          <ul className="mt-3.5 space-y-3 text-sm text-gray-600">
            {[
              ['2 min/day', 'anonymous Hugging Face GPU allowance'],
              ['5 min/day', 'with a free HF token on the server'],
              ['~1 LTX-2 clip', 'or several short Wan 2.2 clips per day'],
              ['$0', 'always — no credit balance exists in this app'],
            ].map(([k, v]) => (
              <li key={k} className="flex items-start gap-3">
                <span className="w-24 shrink-0 font-mono text-xs font-semibold text-brand-700">{k}</span>
                <span className="text-gray-600">{v}</span>
              </li>
            ))}
          </ul>
          <Link
            to="/app/analytics"
            className="mt-4 flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:text-brand-700"
          >
            <Sparkles className="h-4 w-4" /> See your usage
          </Link>
        </div>
      </section>
    </div>
  );
};

const TONES: Record<string, string> = {
  brand: 'bg-brand-50 text-brand-600',
  violet: 'bg-violet-50 text-violet-600',
  cyan: 'bg-cyan-50 text-cyan-600',
  gray: 'bg-gray-100 text-gray-500',
};

const Stat = ({
  icon: Icon, label, value, sub, tone,
}: { icon: any; label: string; value: string; sub: string; tone: string }) => (
  <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
    <span className={`grid h-10 w-10 place-items-center rounded-xl ${TONES[tone] || TONES.gray}`}>
      <Icon className="h-[18px] w-[18px]" />
    </span>
    <p className="mt-3.5 text-2xl font-bold text-gray-900">{value}</p>
    <p className="text-sm font-medium text-gray-500">{label}</p>
    <p className="mt-1 text-[11px] leading-snug text-gray-400">{sub}</p>
  </div>
);

export default Dashboard;
