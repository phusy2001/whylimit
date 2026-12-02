// Builds a made-up Claude Code history so WhyLimit can be tried (and photographed) without real data:
// three projects, 30 days of sessions with a busy last week and a costly session today, big shell
// output, repeated reads, an MCP server, compactions, a quota reading. Nothing here is real.
//
//   npm run demo                  build the data in build/demo-home and open VS Code on it
//   npm run demo -- --no-launch   only build the data
//
// Same seed, same data (only the times move with the clock).

import * as fs from 'fs';
import * as path from 'path';
import { session, claudeJson, HOUR } from '../test/fixtures';
const DAY = 24 * HOUR;

/** Small seeded random generator, so every run builds the same history. */
function rng(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const PROJECTS = { shop: '-Users-dev-web-shop', api: '-Users-dev-api-server', docs: '-Users-dev-docs-site' };
export const DEMO_WORKSPACE = '/Users/dev/web-shop';
export const DEMO_PROJECT = 'web-shop';
const OPUS = 'claude-opus-demo';
const SONNET = 'claude-sonnet-demo';

/** Puts what Claude Code writes before the first reply in front of a session file: a title and the start-up context. */
function decorate(file: string, title: string) {
  const blob = (text: string) => JSON.stringify({ type: 'api-request-blob', message: { content: [{ text }] } });
  const shape = { type: 'api-request-shape', shape: { system: [{ text: 'You are Claude Code. '.repeat(260) }], tools: [{ name: 'Bash', description: 'x'.repeat(1400) }, { name: 'Read', description: 'y'.repeat(700) }, { name: 'Edit', description: 'z'.repeat(900) }] } };
  const mcp = ['deferred tools', ...Array.from({ length: 46 }, (_, i) => `mcp__github__tool_${i}`), 'MCP Server Instructions', '## github', 'Use it for pull requests and issues. '.repeat(40)].join('\n');
  const skills = 'The following skills are available:\n- commit: Make a commit\n- review: Review code\n- plugin:deep: Dig deep\nAvailable agent types: general-purpose';
  const head = [
    JSON.stringify({ type: 'ai-title', aiTitle: title }), JSON.stringify(shape),
    blob(`Contents of /Users/dev/web-shop/CLAUDE.md (project instructions):\n${'Project rules and conventions. '.repeat(500)}`),
    blob(`Today is a day.\n${mcp}\n${skills}`),
  ];
  fs.writeFileSync(file, head.join('\n') + '\n' + fs.readFileSync(file, 'utf8'));
}

const bash = (command: string, resultChars: number) => ({ name: 'Bash', input: { command }, resultChars });
const read = (file: string, resultChars: number) => ({ name: 'Read', input: { file_path: file }, resultChars });

export function buildDemo(home: string, now = Date.now()) {
  const projects = path.join(home, '.claude', 'projects');
  fs.rmSync(home, { recursive: true, force: true });
  fs.mkdirSync(projects, { recursive: true });
  const rand = rng(7);
  const price = (i: number, o: number) => ({ inputTokens: i, outputTokens: o, promptCacheWriteTokens: i * 1.25, promptCacheWrite1hTokens: i * 2, promptCacheReadTokens: i * 0.1 });
  claudeJson(home, {
    prices: { [OPUS]: price(5, 25), [SONNET]: price(3, 15) },
    util: { fetchedAt: now - 20 * 60e3, five: { utilization: 62, resets_at: new Date(now + 2.5 * HOUR).toISOString() }, week: { utilization: 71, resets_at: new Date(now + 3 * DAY).toISOString() } },
  });

  // Thirty days of ordinary work in all three projects, a little heavier in the last week and on the pricier model.
  const TITLES = ['Fix the cart total rounding', 'Add a discount code field', 'Refactor the order service', 'Write tests for payments', 'Investigate slow product search', 'Update the API docs', 'Migrate to the new auth library'];
  for (let d = 30; d >= 1; d--) {
    const recent = d <= 7;
    const sessions = rand() < 0.9 ? (rand() < 0.35 ? 2 : 1) : 0;
    for (let n = 0; n < sessions; n++) {
      const project = [PROJECTS.shop, PROJECTS.shop, PROJECTS.api, PROJECTS.docs][Math.floor(rand() * 4)];
      const start = new Date(now - d * DAY).setHours(9 + Math.floor(rand() * 8), Math.floor(rand() * 60), 0, 0);
      const s = session(projects, project, `h-${d}-${n}`);
      const model = project === PROJECTS.docs || rand() < (recent ? 0.3 : 0.45) ? SONNET : OPUS;
      const turns = 8 + Math.floor(rand() * 9);
      for (let i = 0; i < turns; i++) {
        s.reply(start + i * 100e3, {
          model, read: 14000 + i * (recent ? 7500 : 6000), write: 3500, out: 250 + Math.floor(rand() * 500),
          tools: rand() < 0.4 ? [bash('npm test', recent ? 14000 : 9000)] : [],
        });
      }
      s.save();
      if (recent) decorate(s.file, TITLES[Math.floor(rand() * TITLES.length)]);
    }
  }

  // Today: one long, expensive session in web-shop, with the habits the panel points out.
  const busy = session(projects, PROJECTS.shop, 'today');
  const t0 = now - 3.5 * HOUR;
  let t = t0;
  busy.reply(t, { model: OPUS, write: 38000, out: 300 });
  for (let i = 0; i < 40; i++) {
    t += 4.5 * 60e3;
    busy.reply(t, {
      model: OPUS, read: 38000 + i * 9000, write: 5000, out: 450, think: i % 3 ? 0 : 1200, skill: i % 8 === 0 ? 'commit' : undefined,
      tools: [
        i % 2 ? bash('npm run build', 34000) : bash('git log --stat', 1200),
        read('/Users/dev/web-shop/src/checkout/cart.ts', 42000),
        ...(i % 5 === 0 ? [{ name: 'mcp__github__list_issues', input: {}, resultChars: 26000 }] : []),
        ...(i % 7 === 0 ? [{ name: 'Task', input: { subagent_type: 'general-purpose' }, resultChars: 3500 }] : []),
      ],
    });
    if (i % 7 === 0) busy.reply(t + 5e3, { model: OPUS, read: 22000, write: 2500, out: 600, side: true });
    if (i === 22) busy.compact(t + 20e3, 'auto', 228000, 26000);
  }
  busy.save();
  decorate(busy.file, 'Rework the checkout flow');

  // A short routine session on the lighter model (a quick fix), and one more in api-server.
  const quick = session(projects, PROJECTS.docs, 'quick').reply(now - 90 * 60e3, { model: SONNET, write: 15000 });
  quick.reply(now - 88 * 60e3, { model: SONNET, read: 15000, write: 600 }).save();
  decorate(quick.file, 'Fix a typo in the docs');
  const api = session(projects, PROJECTS.api, 'api-today');
  for (let i = 0; i < 9; i++) api.reply(now - 2 * HOUR + i * 4 * 60e3, { model: OPUS, read: 24000 + i * 6000, write: 3000, out: 400, tools: i % 3 === 0 ? [bash('pytest -x', 9000)] : [] });
  api.save();
  decorate(api.file, 'Add pagination to /orders');
}

if (require.main === module) {
  const home = path.resolve(__dirname, '..', 'build', 'demo-home');
  buildDemo(home);
  console.log(`Demo history written to ${home}`);
  if (process.argv.includes('--no-launch')) process.exit(0);
  const { spawn } = require('child_process') as typeof import('child_process');
  const root = path.resolve(__dirname, '..');
  const profile = path.join(root, 'build', 'demo-profile');
  // The settings below make the extension read the demo folder, show the all-projects view and start in English.
  fs.mkdirSync(path.join(profile, 'User'), { recursive: true });
  fs.writeFileSync(path.join(profile, 'User', 'settings.json'), JSON.stringify({ 'whylimit.scope': 'all', 'whylimit.language': 'en', 'workbench.startupEditor': 'none', 'telemetry.telemetryLevel': 'off' }, null, 2));
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  console.log('Opening VS Code with a separate profile (your own settings and extensions are not touched)…');
  const child = spawn(process.env.VSCODE_BIN || 'code', [`--extensionDevelopmentPath=${root}`, `--user-data-dir=${profile}`, '--new-window', '--disable-extensions', root], { env, stdio: 'inherit', shell: process.platform === 'win32' });
  child.on('error', () => { console.error('Could not start `code`. Install the "code" shell command, or set VSCODE_BIN to the VS Code executable.'); process.exit(1); });
}
