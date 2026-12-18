import api, { resolveApiUrl } from '../api/axios';

export type RenderMode = 'text-to-video' | 'image-to-video';

export interface Engine {
  id: string;
  label: string;
  space_id: string;
  space_url?: string | null;
  host?: string | null;
  modes: RenderMode[];
  min_duration: number;
  max_duration: number;
  fps: number;
  audio: boolean;
  respects_aspect_ratio: boolean;
  requires_image: boolean;
  online: boolean;
  stage: string;
  replicas?: number | null;
  hardware?: string | null;
  authenticated: boolean;
  stub: boolean;
  quota_note?: string | null;
  gpu_seconds_per_call?: number;
}

export interface NamedOption {
  id: string;
  label: string;
  group?: string;
  use?: string;
  prompt?: string;
}

export interface DirectorCatalog {
  camera_moves: NamedOption[];
  looks: NamedOption[];
  lenses: NamedOption[];
  motions: NamedOption[];
  locks: NamedOption[];
  aspect_ratios: (NamedOption & { use: string })[];
  engines: Engine[];
  default_negative_prompt: string;
}

export interface QuotaTier {
  tier: string;
  gpu_minutes_per_day: number;
  queue_priority: string;
  beyond_quota?: string;
}

export interface CatalogResponse {
  engines: Engine[];
  catalog: DirectorCatalog;
  quota: { tiers: QuotaTier[]; notes: string[]; configured_token: boolean };
  video_enabled: boolean;
}

export interface VideoJob {
  id: number;
  title: string;
  mode: RenderMode;
  subject: string;
  prompt: string;
  engine?: string | null;
  space_id?: string | null;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  phase?: string | null;
  progress: number;
  camera_move?: string | null;
  look?: string | null;
  lens?: string | null;
  motion?: string | null;
  subject_lock?: string | null;
  aspect_ratio?: string | null;
  duration_seconds?: number | null;
  audio: boolean;
  width?: number | null;
  height?: number | null;
  seed?: number | null;
  steps?: number | null;
  error_code?: string | null;
  error_detail?: string | null;
  video_url?: string | null;
  remote_url?: string | null;
  has_video: boolean;
  simulated: boolean;
  queue_seconds?: number | null;
  gpu_seconds?: number | null;
  settings_snapshot?: { warnings?: string[]; estimated_gpu_seconds?: number; image_attached?: boolean } | null;
  created_at: string;
  started_at?: string | null;
  finished_at?: string | null;
}

export interface VideoRequest {
  subject: string;
  title?: string;
  mode: RenderMode;
  engine?: string | null;
  camera_move?: string | null;
  look?: string | null;
  lens?: string | null;
  motion?: string;
  lock?: string | null;
  aspect_ratio: string;
  duration_seconds: number;
  audio: boolean;
  seed?: number | null;
  steps?: number | null;
  asset_id?: number | null;
}

export interface VideoStats {
  total_jobs: number;
  succeeded: number;
  clip_seconds: number;
  gpu_seconds: number;
  active: number;
  stub_mode: boolean;
  authenticated: boolean;
}

export const fetchCatalog = async (): Promise<CatalogResponse> =>
  (await api.get<CatalogResponse>('/videos/catalog')).data;

export const createRender = async (payload: VideoRequest): Promise<VideoJob> =>
  (await api.post<VideoJob>('/videos/', payload)).data;

export const fetchRender = async (id: number): Promise<VideoJob> =>
  (await api.get<VideoJob>(`/videos/${id}`)).data;

export const fetchRenders = async (limit = 50, status?: string): Promise<VideoJob[]> =>
  (await api.get<VideoJob[]>('/videos/', { params: { limit, ...(status ? { status_filter: status } : {}) } })).data;

export const fetchVideoStats = async (): Promise<VideoStats> =>
  (await api.get<VideoStats>('/videos/stats')).data;

export const deleteRender = async (id: number) => (await api.delete(`/videos/${id}`)).data;

export const uploadFrame = async (file: File): Promise<{ id: number; filename: string; url: string; bytes: number }> => {
  const form = new FormData();
  form.append('file', file);
  const { data } = await api.post('/videos/assets', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return { ...data, url: resolveApiUrl(data.url) };
};

export const clipSrc = (job?: VideoJob | null): string =>
  job?.video_url ? resolveApiUrl(job.video_url) : '';

/** Seconds a render has typically taken, from what the backend measured. */
export const elapsedSeconds = (job: VideoJob): number => {
  const start = job.started_at ? new Date(job.started_at + 'Z').getTime() : new Date(job.created_at + 'Z').getTime();
  const end = job.finished_at ? new Date(job.finished_at + 'Z').getTime() : Date.now();
  return Math.max(0, Math.round((end - start) / 1000));
};

export const CAMERA_GROUPS = ['Approach', 'Reveal', 'Aerial', 'Orbit', 'Travel', 'Hold', 'Specialty', 'Time'];

export const fmtDuration = (seconds?: number | null): string => {
  if (!seconds && seconds !== 0) return '—';
  if (seconds < 60) return `${seconds.toFixed(seconds % 1 === 0 ? 0 : 1)}s`;
  const m = Math.floor(seconds / 60);
  return `${m}m ${Math.round(seconds % 60)}s`;
};
