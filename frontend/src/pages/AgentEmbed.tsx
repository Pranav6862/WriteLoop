/**
 * The public embed target: `/widget/agent?p=<token>`.
 *
 * Kept deliberately tiny and chrome-free — no auth, no sidebar, no analytics —
 * because it loads inside someone else's page. The iframe gets the persona,
 * accent and voice from `/api/v1/agent/config/<token>`; the owner's knowledge
 * text is never sent to this document.
 */
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Clapperboard, ShieldAlert } from 'lucide-react';
import AgentWidget from '../components/AgentWidget';
import { fetchPublicConfig, PublicAgentConfig } from '../lib/agent';
import { apiError } from '../api/axios';

const AgentEmbed = () => {
  const [params] = useSearchParams();
  const token = params.get('p') || '';
  const [config, setConfig] = useState<PublicAgentConfig | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setError('Add ?p=<your agent token> to this URL.');
      return;
    }
    fetchPublicConfig(token)
      .then(setConfig)
      .catch((err) => setError(apiError(err, 'No embedded agent was found at this link.')));
  }, [token]);

  useEffect(() => {
    document.title = config?.name ? `${config.name} · assistant` : 'Assistant';
  }, [config?.name]);

  if (error) {
    return (
      <div className="stage grain grid min-h-screen place-items-center px-6 text-center text-white">
        <div className="max-w-sm">
          <ShieldAlert className="mx-auto h-6 w-6 text-white/50" />
          <p className="mt-3 font-display text-base font-semibold">This embed is not configured</p>
          <p className="mt-1.5 text-sm leading-relaxed text-white/60">{error}</p>
          <a
            href="/app/agent"
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-white/10 px-3.5 py-2 text-xs font-medium text-white hover:bg-white/20"
          >
            <Clapperboard className="h-3.5 w-3.5" /> Open WriteLoop Agent Studio
          </a>
        </div>
      </div>
    );
  }

  if (!config) {
    return (
      <div className="stage grain grid min-h-screen place-items-center text-white/60">
        <span className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em]">
          <span className="h-1.5 w-1.5 animate-blink rounded-full bg-neon-cyan" /> loading agent
        </span>
      </div>
    );
  }

  const persona = { ...config.persona, tagline: config.welcome || config.persona.tagline };

  return (
    <div className="stage min-h-screen p-0">
      <AgentWidget
        presetToken={token}
        persona={persona}
        title={config.name}
        subtitle={persona.role}
        accent={config.accent}
        avatarGlb={config.avatar_glb}
        voice={{ lang: config.voice_lang, rate: config.voice_rate, pitch: config.voice_pitch }}
        compact
        className="h-screen rounded-none border-0"
      />
    </div>
  );
};

export default AgentEmbed;
