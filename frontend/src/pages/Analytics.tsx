import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/axios';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Clock,
  Cpu,
  Film,
  PenTool,
  PieChart,
  Play,
  Zap,
} from 'lucide-react';
import { VideoJob, fetchRenders } from '../lib/video';

interface AnalyticsData {
  total_generations: number;
  total_tokens: number;
  category_breakdown: Record<string, number>;
  total_videos: number;
  videos_succeeded: number;
  videos_rendered_seconds: number;
  videos_gpu_seconds: number;
  videos_in_queue_seconds: number;
  recent_videos: VideoJob[];
}

const METRIC_TONES: Record<string, string> = {
  brand: 'bg-brand-50 text-brand-600',
  violet: 'bg-violet-50 text-violet-600',
  cyan: 'bg-cyan-50 text-cyan-600',
  amber: 'bg-amber-50 text-amber-600',
  gray: 'bg-gray-100 text-gray-500',
};

const Metric = ({
  icon: Icon, label, value, sub, tone = 'brand',
}: { icon: any; label: string; value: string; sub?: string; tone?: string }) => (
  <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
    <span className={`grid h-10 w-10 place-items-center rounded-xl ${METRIC_TONES[tone]}`}>
      <Icon className="h-[18px] w-[18px]" />
    </span>
    <p className="mt-3.5 text-2xl font-bold text-gray-900">{value}</p>
    <p className="text-sm font-medium text-gray-500">{label}</p>
    {sub && <p className="mt-1 text-[11px] leading-snug text-gray-400">{sub}</p>}
  </div>
);

const Bar = ({ label, value, max, hint }: { label: string; value: number; max: number; hint?: string }) => (
  <div>
    <div className="flex items-baseline justify-between text-sm">
      <span className="font-medium text-gray-700">{label}</span>
      <span className="font-mono text-gray-900">{value}{hint ? ` ${hint}` : ''}</span>
    </div>
    <div className="mt-1.5 h-2 rounded-full bg-gray-100">
      <div
        className="h-2 rounded-full bg-gradient-to-r from-brand-500 to-neon-violet"
        style={{ width: `${max ? Math.max(3, Math.round((value / max) * 100)) : 0}%` }}
      />
    </div>
  </div>
);

const Analytics = () => {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [jobs, setJobs] = useState<VideoJob[]>([]);

  useEffect(() => {
    api.get<AnalyticsData>('/analytics/').then((res) => setData(res.data)).catch(console.error);
    fetchRenders(200).then(setJobs).catch(() => undefined);
  }, []);

  if (!data) return <div className="animate-pulse h-72 rounded-2xl bg-gray-200" />;

  const byEngine: Record<string, number> = {};
  const byStatus: Record<string, number> = {};
  jobs.forEach((j) => {
    if (j.engine) byEngine[j.engine] = (byEngine[j.engine] || 0) + 1;
    byStatus[j.status] = (byStatus[j.status] || 0) + 1;
  });
  const engineMax = Math.max(1, ...Object.values(byEngine));
  const categoryEntries = Object.entries(data.category_breakdown || {});
  const categoryMax = Math.max(1, ...categoryEntries.map(([, v]) => v));
  const totalCats = categoryEntries.reduce((a, [, v]) => a + v, 0);
  const successRate = data.total_videos ? Math.round((data.videos_succeeded / data.total_videos) * 100) : 0;
  const avgGpu = data.videos_succeeded ? data.videos_gpu_seconds / data.videos_succeeded : 0;

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-7">
        <h1 className="font-display text-2xl font-bold text-gray-900">Usage</h1>
        <p className="mt-1 text-sm text-gray-500">
          What you made, and what it cost in free GPU time. No money has ever been spent on these numbers.
        </p>
      </div>

      {/* ------------------------------------------------------------ video */}
      <section className="mb-9">
        <h2 className="font-display mb-3.5 flex items-center gap-2 text-base font-bold text-gray-900">
          <Film className="h-[18px] w-[18px] text-brand-600" /> Video studio
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Metric icon={CheckCircle2} label="Clips rendered" value={String(data.videos_succeeded)}
            sub={data.total_videos ? `${successRate}% success across ${data.total_videos} jobs` : 'no jobs yet'} tone="brand" />
          <Metric icon={Play} label="Screen time" value={`${data.videos_rendered_seconds.toFixed(0)}s`}
            sub="duration of finished clips" tone="violet" />
          <Metric icon={Zap} label="GPU seconds spent" value={data.videos_gpu_seconds.toFixed(0)}
            sub={avgGpu ? `≈ ${avgGpu.toFixed(0)}s per clip` : 'from the free ZeroGPU pool'} tone="cyan" />
          <Metric icon={Clock} label="Time queued" value={data.videos_in_queue_seconds.toFixed(0)}
            sub="waiting behind other users, not working" tone="amber" />
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <h3 className="mb-4 flex items-center gap-2 text-sm font-bold text-gray-900">
              <Cpu className="h-4 w-4 text-gray-400" /> Renders by engine
            </h3>
            {Object.keys(byEngine).length ? (
              <div className="space-y-3.5">
                {Object.entries(byEngine).map(([engine, count]) => (
                  <Bar key={engine} label={engine} value={count} max={engineMax} hint="jobs" />
                ))}
              </div>
            ) : (
              <p className="py-6 text-center text-sm text-gray-500">
                Nothing rendered yet. <Link to="/app/studio" className="text-brand-600 hover:underline">Open the studio</Link>.
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <h3 className="mb-4 flex items-center gap-2 text-sm font-bold text-gray-900">
              <Activity className="h-4 w-4 text-gray-400" /> Job outcomes
            </h3>
            {Object.keys(byStatus).length ? (
              <div className="space-y-3.5">
                {Object.entries(byStatus).map(([status, count]) => (
                  <Bar key={status} label={status} value={count} max={Math.max(...Object.values(byStatus))} hint="jobs" />
                ))}
              </div>
            ) : (
              <p className="py-6 text-center text-sm text-gray-500">No jobs recorded.</p>
            )}
            <p className="mt-4 text-[11px] leading-relaxed text-gray-400">
              Failed jobs cost you nothing: WriteLoop does not pay for renders either — the GPU allowance is
              Hugging Face&apos;s, and a quota rejection simply means trying later.
            </p>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ words */}
      <section>
        <h2 className="font-display mb-3.5 flex items-center gap-2 text-base font-bold text-gray-900">
          <PenTool className="h-[18px] w-[18px] text-gray-400" /> Writer (supporting feature)
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Metric icon={BarChart3} label="Text generations" value={String(data.total_generations)} tone="gray" />
          <Metric icon={Zap} label="Tokens (estimated)" value={data.total_tokens.toLocaleString()} tone="gray" />
          <Metric
            icon={PieChart}
            label="Active categories"
            value={String(categoryEntries.length)}
            sub={totalCats ? `${totalCats} pieces written` : undefined}
            tone="gray"
          />
          <Metric icon={Activity} label="Words per finished clip"
            value={data.videos_succeeded ? (data.total_generations / data.videos_succeeded).toFixed(0) : '—'}
            sub="how much writing each render needed" tone="gray" />
        </div>

        <div className="mt-5 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <h3 className="mb-4 flex items-center gap-2 text-sm font-bold text-gray-900">
            <PieChart className="h-4 w-4 text-gray-400" /> Writing by category
          </h3>
          {totalCats > 0 ? (
            <div className="space-y-3.5">
              {categoryEntries.map(([category, count]) => (
                <Bar key={category} label={category} value={count} max={categoryMax} hint={`(${Math.round((count / totalCats) * 100)}%)`} />
              ))}
            </div>
          ) : (
            <div className="py-6 text-center text-sm text-gray-500">
              No writing yet. The <Link to="/app/generate" className="text-brand-600 hover:underline">Writer</Link> turns a
              rendered clip into a script, caption or launch email.
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

export default Analytics;
