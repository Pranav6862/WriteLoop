import api from '../api/axios';

export interface AgentPersona {
  id: string;
  name: string;
  role: string;
  tagline: string;
  voice: { lang: string; rate: number; pitch: number };
  starters: string[];
}

export interface AgentPersonasResponse {
  personas: AgentPersona[];
  enabled: boolean;
  /** true when replies are scripted locally (AGENT_STUB) rather than model-made */
  stub?: boolean;
  rate_limit_per_minute: number;
  voice: { engine: string; cost: string; notes: string[] };
}

export interface AgentReplyPayload {
  message: string;
  persona?: string;
  preset?: string;
  history: { role: 'user' | 'assistant'; content: string }[];
}

export interface AgentReplyResponse {
  reply: string;
  provider: string;
  tokens: number;
  persona: string;
  voice: { lang: string; rate: number; pitch: number };
  suggestions: string[];
  took_ms: number;
  remaining_this_minute: number;
}

export interface AgentPreset {
  id: number;
  name: string;
  persona: string;
  knowledge?: string | null;
  welcome?: string | null;
  accent: string;
  voice_lang: string;
  voice_rate: number;
  voice_pitch: number;
  avatar_glb?: string | null;
  token: string;
  is_public: boolean;
  created_at: string;
  embed_path?: string | null;
}

export interface PublicAgentConfig {
  name: string;
  persona: Omit<AgentPersona, 'system'>;
  welcome?: string | null;
  accent: string;
  voice_lang: string;
  voice_rate: number;
  voice_pitch: number;
  avatar_glb?: string | null;
  provider_note?: string | null;
}

/**
 * provider tells you where the words came from: "g4f"/"openai" are real
 * completions, "stub" is scripted by the server, and "offline" is assembled from
 * the persona's own notes because no provider answered. Never a silent fake.
 */

export const fetchPersonas = async (): Promise<AgentPersonasResponse> =>
  (await api.get<AgentPersonasResponse>('/agent/personas')).data;

export const fetchPublicConfig = async (token: string): Promise<PublicAgentConfig> =>
  (await api.get<PublicAgentConfig>(`/agent/config/${encodeURIComponent(token)}`)).data;

/**
 * Ask the agent something. Deliberately a raw call (no auth header needed) so a
 * cross-origin iframe embed works with the same code as the studio preview.
 */
export const replyFromAgent = async (payload: AgentReplyPayload): Promise<AgentReplyResponse> =>
  (await api.post<AgentReplyResponse>('/agent/reply', payload, { timeout: 45000 })).data;

export const savePreset = async (payload: Omit<AgentPreset, 'id' | 'token' | 'is_public' | 'created_at' | 'embed_path'>): Promise<AgentPreset> =>
  (await api.post<AgentPreset>('/agent/presets', payload)).data;

export const listPresets = async (): Promise<AgentPreset[]> =>
  (await api.get<AgentPreset[]>('/agent/presets')).data;

export const deletePreset = async (id: number): Promise<void> => {
  await api.delete(`/agent/presets/${id}`);
};

/**
 * Origin the embed should point at. The iframe lives on the *site*, not the
 * API, so prefer VITE_SITE_URL, then whatever origin this page is served from.
 */
export function siteOrigin(): string {
  const configured = (import.meta.env.VITE_SITE_URL as string | undefined)?.replace(/\/$/, '');
  if (configured) return configured;
  if (typeof window !== 'undefined' && window.location?.origin) return window.location.origin;
  return '';
}

/** Build the exact snippet a site owner pastes into their page. */
export function embedSnippet(token: string, options: { width?: number; height?: number; label?: string } = {}): string {
  const width = options.width ?? 380;
  const height = options.height ?? 620;
  const label = options.label || 'Ask the assistant';
  const base = siteOrigin();
  return [
    `<!-- WriteLoop 3D agent — paste anywhere before </body> -->`,
    `<iframe`,
    `  src="${base}/widget/agent?p=${token}"`,
    `  width="${width}" height="${height}"`,
    `  title="${label}"`,
    `  loading="lazy"`,
    `  allow="microphone; autoplay"`,
    `  referrerpolicy="no-referrer-when-downgrade"`,
    `  style="border:0;border-radius:18px;box-shadow:0 24px 60px -28px rgba(8,10,20,.75);color-scheme:dark"`,
    `></iframe>`,
  ].join('\n');
}

/** Script-tag form: drops a floating agent in the bottom-right corner. */
export function floatingSnippet(token: string): string {
  const base = siteOrigin();
  return [
    `<script>`,
    `  (function () {`,
    `    var f = document.createElement('iframe');`,
    `    f.src = '${base}/widget/agent?p=${token}';`,
    `    f.title = 'Ask the assistant';`,
    `    f.allow = 'microphone; autoplay';`,
    `    f.loading = 'lazy';`,
    `    f.style.cssText =`,
    `      'position:fixed;right:24px;bottom:24px;width:360px;height:600px;' +`,
    `      'border:0;border-radius:18px;z-index:2147483000;background:#080a14';`,
    `    document.body.appendChild(f);`,
    `  })();`,
    `</script>`,
  ].join('\n');
}
