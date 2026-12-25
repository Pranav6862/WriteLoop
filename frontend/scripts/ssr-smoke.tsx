/*
 * Server render check, plus the guards that are cheap to assert in markup and
 * expensive to notice by eye: the headline has to be real words (an inline-block
 * word split with no spaces between the boxes renders as one unbreakable run),
 * the scrubbers have to stay operable by keyboard, and the generated-page tells —
 * emoji as iconography, violet gradient chrome — must not come back.
 */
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

/* Every route: markup invariants that would otherwise need a browser to spot. */
function check(label: string, html: string): string[] {
  const problems: string[] = [];
  const count = (re: RegExp) => (html.match(re) || []).length;

  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  if (h1) {
    const words = count(/class="split-word/g) + count(/class=\"split-word/g);
    const text = h1[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    // an inline-block word split with nothing between the boxes is one long word
    if (words && !/\s/.test(text)) problems.push(`${label}: h1 words are not separated`);
    if (text.includes('Cinematic AI video') && !text.includes('Cinematic AI video without the credit meter.')) {
      problems.push(`${label}: h1 lost its words -> "${text}"`);
    }
  }
  // emoji used as iconography: the loudest sign of a generated page
  const emoji = count(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu);
  if (emoji) problems.push(`${label}: ${emoji} emoji glyph(s) in the markup`);
  // The blue/violet/cyan palette was the whole problem. Check the class attributes and
  // the inline styles rather than the prose - "Neon Night" is a grade the product ships.
  const attrs = (html.match(/(?:class|style)="[^"]*"/g) || []).join(' ');
  const banned: [RegExp, string][] = [
    [/\b(?:bg|text|border|from|via|to)-neon-/, 'the neon accent group is back'],
    [/-violet-/, 'violet chrome'],
    [/-cyan-/, 'cyan chrome'],
    [/#(?:3563ff|598bff|8eb4ff|bcd2ff|d9e6ff|8b5cf6|22d3ee|a3e635)/i, 'a blue or violet literal'],
    [/rgba\((?:53|89|139|140|142|34), ?\d/, 'a blue rgba literal'],
  ];
  for (const [re, why] of banned) if (re.test(attrs)) problems.push(`${label}: ${why}`);

  // every slider on the page must be operable without a pointer
  const sliders = html.match(/<div[^>]*role="slider"[^>]*>/g) || [];
  for (const tag of sliders) {
    if (!/aria-label=/.test(tag)) problems.push(`${label}: a role="slider" has no accessible name`);
    if (!/tabindex="0"/.test(tag)) problems.push(`${label}: a role="slider" is not focusable`);
    if (!/aria-valuemax=/.test(tag)) problems.push(`${label}: a role="slider" has no range`);
  }
  return problems;
}

export function run(): string[] {
  const failures: string[] = [];
  for (const [label, Comp, url] of PAGES) {
    try {
      const html = renderToString(
        <MemoryRouter initialEntries={[url]}>
          <Comp />
        </MemoryRouter>,
      );
      if (!html.length) {
        failures.push(`${label}: empty output`);
        continue;
      }
      const problems = check(label, html);
      failures.push(...problems);
      if (problems.length) problems.forEach((f) => console.log(`  FAIL ${f}`));
      else console.log(`  ok   ${label.padEnd(16)} ${html.length} chars`);
    } catch (err) {
      failures.push(`${label}: ${(err as Error).message}`);
      console.log(`  FAIL ${label}: ${(err as Error).message}`);
    }
  }
  return failures;
}
