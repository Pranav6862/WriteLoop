/* Temporary build check: can every route at least render on a server? */
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import LandingPage from '../src/pages/LandingPage';
import LoginPage from '../src/pages/LoginPage';
import RegisterPage from '../src/pages/RegisterPage';
import Dashboard from '../src/pages/Dashboard';
import VideoStudio from '../src/pages/VideoStudio';
import VideoLibrary from '../src/pages/VideoLibrary';
import ContentGenerator from '../src/pages/ContentGenerator';
import ContentHistory from '../src/pages/ContentHistory';
import Analytics from '../src/pages/Analytics';
import ProfileSettings from '../src/pages/ProfileSettings';
import AgentStudio from '../src/pages/AgentStudio';
import AgentEmbed from '../src/pages/AgentEmbed';

const PAGES: [string, React.ComponentType, string][] = [
  ['/', LandingPage, '/'],
  ['/login', LoginPage, '/login'],
  ['/register', RegisterPage, '/register'],
  ['/app', Dashboard, '/app'],
  ['/app/studio', VideoStudio, '/app/studio'],
  ['/app/videos', VideoLibrary, '/app/videos'],
  ['/app/generate', ContentGenerator, '/app/generate'],
  ['/app/history', ContentHistory, '/app/history'],
  ['/app/analytics', Analytics, '/app/analytics'],
  ['/app/profile', ProfileSettings, '/app/profile'],
  ['/app/agent', AgentStudio, '/app/agent'],
  ['/widget/agent', AgentEmbed, '/widget/agent?p=test'],
];

export function run(): string[] {
  const failures: string[] = [];
  for (const [label, Comp, url] of PAGES) {
    try {
      const html = renderToString(
        <MemoryRouter initialEntries={[url]}>
          <Comp />
        </MemoryRouter>,
      );
      if (!html.length) failures.push(`${label}: empty output`);
      else console.log(`  ok   ${label.padEnd(16)} ${html.length} chars`);
    } catch (err) {
      failures.push(`${label}: ${(err as Error).message}`);
      console.log(`  FAIL ${label}: ${(err as Error).message}`);
    }
  }
  return failures;
}
