// The panel (render.ts) and the Markdown export, run on a rich fake history in both languages:
// every tab, every chart mode, with and without a project, quota and tracked suggestions.
// The checks are about structure and "no holes" (no undefined/NaN in the text), not exact wording.

import { setup, session, claudeJson, HOUR } from './fixtures';
import * as fs from 'fs';
import * as path from 'path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AppliedEntry, CalibPoint, Config, ComputeResult, PanelData } from '../src/types';
const home = setup(); // must run before WhyLimit modules are loaded

const NOW = Date.now();
const DAY = 24 * HOUR;
const projects = path.join(home, '.claude', 'projects');
const APP = '-Users-me-work-app';
const OTHER = '-Users-me-other';
const price = (i: number, o: number) => ({ inputTokens: i, outputTokens: o, promptCacheWriteTokens: i * 1.25, promptCacheWrite1hTokens: i * 2, promptCacheReadTokens: i * 0.1 });
claudeJson(home, {
  prices: { 'claude-opus-test': price(5, 25), 'claude-sonnet-test': price(3, 15) },
  util: {
    fetchedAt: NOW - HOUR,
    five: { utilization: 85, resets_at: new Date(NOW + 2 * HOUR).toISOString() },
    week: { utilization: 92, resets_at: new Date(NOW + 3 * DAY).toISOString() },
  },
});

/** The records Claude Code writes before the first reply: the request's shape and the context it was sent with. */
function withBaseline(file: string) {
  const shape = { type: 'api-request-shape', shape: { system: [{ text: 'You are Claude Code. '.repeat(200) }], tools: [{ name: 'Bash', description: 'x'.repeat(800) }, { name: 'Read', description: 'y'.repeat(400) }] } };
  const mcp = ['deferred tools', ...Array.from({ length: 30 }, (_, i) => `mcp__github__tool_${i}`), 'MCP Server Instructions', '## github', 'Use it for pull requests. '.repeat(20)].join('\n');
  const skills = 'The following skills are available:\n- commit: Make a commit\n- review: Review code\n- plugin:deep: Dig deep\nAvailable agent types: general-purpose';
  const blob = (text: string) => JSON.stringify({ type: 'api-request-blob', message: { content: [{ text }] } });
  const lines = [
    JSON.stringify({ type: 'ai-title', aiTitle: 'Fix the flaky <b>build</b>' }),
    JSON.stringify(shape),
    blob(`Contents of /Users/me/work/app/CLAUDE.md (project instructions):\n${'rules '.repeat(400)}`),
    blob(`Today is a day.\n${mcp}\n${skills}`),
  ];
  fs.writeFileSync(file, lines.join('\n') + '\n' + fs.readFileSync(file, 'utf8'));
}

// The busy session of the project, a few hours ago: big commands (one repeated, one limited), big reads, an MCP result,
// a sub-agent, thinking, the long-context zone, and two compactions. Mostly on the pricier model.
const t0 = NOW - 4 * HOUR;
const bash = (command: string, resultChars: number) => ({ name: 'Bash', input: { command }, resultChars });
const read = (file: string, resultChars: number) => ({ name: 'Read', input: { file_path: file }, resultChars });
const main = session(projects, APP, 'busy');
let t = t0;
main.reply(t, { model: 'claude-opus-test', write: 30000, out: 300 });
for (let i = 0; i < 24; i++) {
  t += 90e3;
  main.reply(t, {
    model: 'claude-opus-test', read: 30000 + i * 7000, write: 4000, out: 400, think: i % 3 ? 0 : 900, skill: i % 4 === 0 ? 'commit' : undefined,
    tools: [
      i % 2 ? bash('npm test', 30000) : bash('git log | head -50', 800),
      read('/Users/me/work/app/src/big.ts', 40000),
      ...(i % 5 === 0 ? [{ name: 'mcp__github__list_issues', input: {}, resultChars: 25000 }] : []),
      ...(i % 6 === 0 ? [{ name: 'Task', input: { subagent_type: 'general-purpose' }, resultChars: 3000 }] : []),
    ],
  });
  if (i % 6 === 0) main.reply(t + 5e3, { model: 'claude-opus-test', read: 20000, write: 2000, out: 500, side: true });
  if (i === 12) main.compact(t + 20e3, 'auto', 210000, 25000);
  if (i === 20) main.compact(t + 20e3, 'manual', 260000, 20000);
}
main.save();
withBaseline(main.file);

// Quick routine sessions on the cheaper model, and a switch to it halfway.
const quick = session(projects, APP, 'quick').reply(NOW - 2 * HOUR, { model: 'claude-sonnet-test', write: 15000 });
quick.reply(NOW - 2 * HOUR + 60e3, { model: 'claude-sonnet-test', read: 15000, write: 500 });
quick.modelSwitch(NOW - 2 * HOUR + 90e3, 'claude-sonnet-test').save();

// History: a session on most of the last 40 days, in two projects, at different hours (daily and hourly charts, trend, weeks).
for (let d = 1; d <= 40; d++) {
  const day = new Date(new Date(NOW - d * DAY).setHours(9 + (d % 8), 0, 0, 0)).getTime();
  const s = session(projects, d % 3 ? APP : OTHER, `old-${d}`);
  for (let i = 0; i < 4; i++) s.reply(day + i * 120e3, { model: d % 5 ? 'claude-opus-test' : 'claude-sonnet-test', read: 20000 + i * 15000 + d * 500, write: 8000, out: 300, tools: i === 1 ? [bash('npm test', 12000 + d * 300)] : [] });
  s.save();
}

const engine = require('../src/engine') as typeof import('../src/engine');
const I = require('../src/i18n') as typeof import('../src/i18n');
const { html, page, markdown } = require('../src/render') as typeof import('../src/render');

const conf = (o: Partial<Config> = {}): Config => ({ workspace: '/Users/me/work/app', projectName: 'app', scope: 'workspace', days: 7, extraDirs: [], warnK: 0, alertK: 0, routineSkills: ['commit'], ...o });
const applied: AppliedEntry[] = [
  { key: 'compact', a: { id: 'compact', server: null }, at: NOW - 3 * DAY },
  { key: 'bash', a: { id: 'bash', server: null }, at: NOW - 2 * DAY, auto: true },
  { key: 'mcp:github', a: { id: 'mcp', server: 'github' }, at: NOW - 1 * DAY },
];
const calib: CalibPoint[] = [
  { t: NOW - 3 * DAY, kind: 'manual', week: { pct: 30, resetsAt: null }, five: null },
  { t: NOW - 1 * DAY, kind: 'manual', week: { pct: 60, resetsAt: null }, five: null },
];
/** What Insights.compute adds in the extension: the hook state and the picked session. */
const compute = (c: Config, days?: number): PanelData => {
  const res: ComputeResult = engine.compute(c, { applied, dismissed: [], calib, days });
  return { ...res, state: { ...res.state, guard: { installed: false, count: 0 }, session: null } };
};
/** The panel's text without the inlined stylesheet and script (those legitimately mention undefined, NaN…). */
const visible = (h: string) => h.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<script>[\s\S]*?<\/script>/g, '');
const HOLES = /undefined|NaN|\[object|Infinity|null<|>null/;
const langs = [['en', I.en], ['vi', I.vi]] as const;

test('the panel: every tab renders in both languages for 1, 7 and 30 days, in a project and across all projects', () => {
  for (const [name, t] of langs) {
    for (const days of [1, 7, 30]) {
      for (const scope of ['workspace', 'all'] as const) {
        const c = compute(conf({ scope, days }), days);
        assert.equal(c.rep.empty, false, `${name} ${scope} ${days}d has data`);
        const out = html({ ...c, t, scope: c.scope });
        const text = visible(out);
        const where = `${name} ${scope} ${days}d`;
        assert.doesNotMatch(text, HOLES, `${where}: a hole in the text: ${text.match(HOLES)?.[0]} near ${text.slice(Math.max(0, text.search(HOLES) - 80), text.search(HOLES) + 40)}`);
        for (const tab of ['overview', 'culprits', 'sessions', 'progress']) assert.match(out, new RegExp(`data-panel="${tab}"`), `${where}: tab ${tab}`);
        assert.match(out, /<svg/, `${where}: a chart`);
        assert.match(out, new RegExp(`data-days="${days}"`));
      }
    }
  }
});

test('the panel: the drill-down shows the selected session, its timeline and its jumps', () => {
  const c = compute(conf({ scope: 'all' }));
  const sid = Object.keys(c.R.sessionInfo).find((k) => c.R.sessionInfo[k].jumps.length) || Object.keys(c.R.sessionInfo)[0];
  assert.ok(sid, 'a session with data');
  for (const [name, t] of langs) {
    const out = html({ ...c, t, scope: 'all', state: { ...c.state, session: sid } });
    assert.match(out, /id="sess"/, name);
    assert.match(out, new RegExp(`value="${sid}" selected`), `${name}: the picked session is selected`);
    assert.doesNotMatch(visible(out), HOLES, name);
  }
});

test('the panel: tracked suggestions show their before/after state; quota and 5-hour block appear', () => {
  const c = compute(conf({ scope: 'all' }));
  assert.ok(c.state.applied.length >= 1, 'tracked suggestions are evaluated');
  assert.ok(c.rep.quota && c.rep.quota.five, 'the live quota is in the report');
  const out = html({ ...c, t: I.en, scope: 'all' });
  assert.match(out, /85%/, 'five-hour figure from the cached utilization');
  assert.match(out, /92%/, 'weekly figure');
  assert.match(out, /data-untrack/, 'a tracked suggestion can be untracked');
});

test('the panel: reminder hook installed or not, and format issues, change what is shown', () => {
  const c = compute(conf({ scope: 'all' }));
  for (const installed of [true, false]) {
    const out = html({ ...c, t: I.en, scope: 'all', state: { ...c.state, guard: { installed, count: 3 } } });
    assert.doesNotMatch(visible(out), HOLES, `guard ${installed}`);
  }
  c.rep.formatIssues = ['noUsage'] as any;
  const out = html({ ...c, t: I.vi, scope: 'all' });
  assert.doesNotMatch(visible(out), /undefined/, 'a known format issue has its message');
});

test('the panel: no data, no history, and the fallback to all projects', () => {
  const c = compute(conf({ scope: 'all' }));
  for (const [, t] of langs) {
    assert.match(html({ ...c, t, scope: 'all', rep: { ...c.rep, empty: true } as any }), new RegExp(t.empty.slice(0, 12).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(html({ ...c, t, scope: 'all', fellBack: true, projectName: 'brand-new' }), /brand-new/);
  }
  assert.match(page(I.en, '<p>x</p>'), /<p>x<\/p>/);
});

test('the Markdown export: every section, both languages, titles hidden or shown', () => {
  const c = compute(conf({ scope: 'all', days: 7 }), 7);
  for (const [name, t] of langs) {
    for (const showTitles of [false, true]) {
      const md = markdown({ rep: c.rep, t, days: c.days, scopeLabel: t.scopeAll, showTitles });
      assert.doesNotMatch(md, HOLES, `${name}: a hole in the export`);
      for (const h of [t.md.verdict, t.md.health, t.md.actions, t.md.culprits, t.md.sessions]) assert.ok(md.includes(`## ${h}`), `${name}: section ${h}`);
      assert.match(md, /_.+_\n$/, `${name}: ends with the disclaimer`);
      assert.equal(md.includes('Fix the flaky'), showTitles, `${name}: session titles only when asked`);
    }
  }
  const scoped = compute(conf({ scope: 'workspace', days: 30 }), 30);
  const md = markdown({ rep: scoped.rep, t: I.en, days: 30, scopeLabel: I.en.scopeProject('app'), showTitles: false });
  assert.match(md, /app/);
});
