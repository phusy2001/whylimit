// End to end: transcripts and ~/.claude.json on disk -> engine.compute -> the panel's HTML and the Markdown export.
// Each format warning must reach both with its message (and the Claude Code version); a clean history shows none.
import { setup, session, claudeJson, HOUR } from './fixtures';
import * as fs from 'fs';
import * as path from 'path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Config, PanelData } from '../src/types';
const home = setup(); // must run before WhyLimit modules are loaded

const NOW = Date.now();
const projects = path.join(home, '.claude', 'projects');
const engine = require('../src/engine') as typeof import('../src/engine');
const I = require('../src/i18n') as typeof import('../src/i18n');
const { html, markdown } = require('../src/render') as typeof import('../src/render');
const TABLE = { inputTokens: 3, outputTokens: 15, promptCacheWriteTokens: 4, promptCacheWrite1hTokens: 6, promptCacheReadTokens: 0.3 };
claudeJson(home, { prices: { 'claude-sonnet-test': TABLE }, projects: { '/x': {} } });

const TOK = { in: 1000, out: 50000, cr: 1_000_000, cw5: 100000 };
const cost = (t = TOK) => (t.in * 3 + t.out * 15 + t.cr * 0.3 + t.cw5 * 4) / 1e6;
const conf = (name: string): Config => ({ workspace: `/Users/me/e2e/${name}`, projectName: name, scope: 'workspace', days: 7, extraDirs: [], warnK: 0, alertK: 0, routineSkills: [] });
const dir = (name: string) => `-Users-me-e2e-${name}`;
/** Three sessions of $1.45 each, as Claude Code 2.1.334 writes them, with a cost-state: tokens and cost scaled by `tokens` and `k`. */
function sessions(name: string, { model = 'claude-sonnet-test', tokens = 1, k = 1, speed = 'standard', cs = true, unknown = false }: { model?: string; tokens?: number; k?: number; speed?: string; cs?: boolean; unknown?: boolean } = {}) {
  for (let i = 0; i < 3; i++) {
    const s = session(projects, dir(name), `s${i}`).reply(NOW - 2 * HOUR + i * 60e3, { model, input: TOK.in, out: TOK.out, read: TOK.cr, write: TOK.cw5, speed, version: '2.1.334' });
    const t = { ...TOK, out: TOK.out * tokens };
    if (cs) s.costState({ models: { [model]: { ...t, cost: unknown ? 0 : cost(t) * k } }, unknown });
    s.save();
  }
}
/** The panel's text and the export for one project, as the extension builds them (engine.compute, then render). */
function run(name: string, t = I.en) {
  const c = engine.compute(conf(name));
  const data: PanelData = { ...c, state: { ...c.state, guard: { installed: false, count: 0 }, session: null } };
  const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[ch]);
  const messages = I.formatMessages(c.rep, t);
  const page = html({ ...data, t, scope: 'workspace' });
  const md = markdown({ rep: c.rep, t, days: 7, scopeLabel: name, showTitles: false });
  return { c, page, md, messages, esc };
}
/** The issue shows in the panel and the export, with its message and the Claude Code version. */
function shows(name: string, issue: string, quote: RegExp) {
  for (const t of Object.values(I.LANGS)) {
    const r = run(name, t);
    assert.deepEqual(r.c.rep.formatIssues, [issue], `${t.lang}: exactly this issue`);
    assert.equal(r.messages.length, 1);
    assert.match(r.messages[0], /2\.1\.334/, `${t.lang}: the version is in the message`);
    assert.ok(r.page.includes(`<div class="headline"><div>${r.esc(r.messages[0])}</div></div>`), `${t.lang}: in the panel`);
    assert.ok(r.md.includes(`> ${r.messages[0]}\n`), `${t.lang}: in the export`);
  }
  assert.match(run(name).messages[0], quote);
}

test('a clean history: no warning anywhere, and the status bar data still builds', () => {
  sessions('clean');
  const r = run('clean');
  assert.deepEqual(r.c.rep.formatIssues, []);
  assert.deepEqual(r.messages, []);
  assert.doesNotMatch(r.page, /changed its transcript|\(Claude Code 2\.1\.334\)/);
  assert.doesNotMatch(r.md, /^> /m);
  assert.ok(r.c.R.reconcile && r.c.R.reconcile.sessions === 3);
  assert.doesNotThrow(() => engine.status(conf('clean')));
});

test('a model missing from the price table reaches the panel and the export', () => {
  sessions('fallback', { model: 'claude-future-9', cs: false });
  shows('fallback', 'priceFallback', /100% of the cost .* claude-future-9 /);
});

test('with cost-state, that model is priced from it and nothing is reported', () => {
  sessions('derived', { model: 'claude-future-9', k: 1 });
  const r = run('derived');
  assert.deepEqual(r.c.rep.formatIssues, []);
  assert.ok(r.c.R.priceDerived.models.includes('claude-future-9') && r.c.R.priceFallback.share === 0);
});

test('a token mismatch with Claude Code\'s totals reaches the panel and the export', () => {
  sessions('tokens', { tokens: 2 });
  shows('tokens', 'reconcileTokens', /token counts differ from Claude Code's own totals by 34% \(largest: claude-sonnet-test\)/);
});

test('a cost mismatch (with fast mode in use) reaches the panel and the export', () => {
  sessions('cost', { k: 1.5, speed: 'fast' });
  shows('cost', 'reconcileCost', /cost differs by 33% .* 100% of replies did not run in standard speed .* fast mode/);
});

test('a model Claude Code has no price for reaches the panel and the export', () => {
  sessions('unknown', { unknown: true });
  shows('unknown', 'unknownCost', /no price for claude-sonnet-test/);
});

test('replies without usage reach the panel and the export', () => {
  sessions('transcripts');
  const f = path.join(projects, dir('transcripts'), 'broken.jsonl');
  const rec = (i: number) => JSON.stringify({ type: 'assistant', version: '2.1.334', timestamp: new Date(NOW - HOUR + i * 1000).toISOString(), sessionId: 'b', requestId: `b${i}`, message: { model: 'claude-sonnet-test', content: [] } });
  fs.writeFileSync(f, Array.from({ length: 30 }, (_, i) => rec(i)).join('\n') + '\n');
  shows('transcripts', 'transcripts', /changed its transcript format/);
});

test('~/.claude.json without prices, or without anything WhyLimit reads, reaches the panel and the export', () => {
  const file = path.join(home, '.claude.json');
  const original = fs.readFileSync(file, 'utf8');
  try {
    claudeJson(home, { prices: {}, projects: { '/x': {} } });
    sessions('notable', { cs: false });
    shows('notable', 'priceTable', /price table in ~\/\.claude\.json is missing or empty/);
    fs.writeFileSync(file, '{"somethingNew":1}');
    sessions('nojson', { cs: false });
    const r = run('nojson');
    assert.ok(r.c.rep.formatIssues?.includes('claudeJson') && r.md.includes('> ' + r.messages[0]));
  } finally { fs.writeFileSync(file, original); }
});

test('unknown usage keys appear inside a warning, never alone', () => {
  const s = session(projects, dir('keys'), 'k');
  for (let i = 0; i < 3; i++) s.reply(NOW - HOUR + i * 1000, { model: 'claude-sonnet-test', input: TOK.in, out: TOK.out, read: TOK.cr, write: TOK.cw5, version: '2.1.334', extra: { shiny_new_field: 1 } });
  s.save();
  let r = run('keys');
  assert.deepEqual(r.c.rep.formatIssues, []);
  assert.doesNotMatch(r.page + r.md, /shiny_new_field/);
  // The same history plus a real problem: the key rides along in the warning.
  const f = path.join(projects, dir('keys'), 'u.jsonl');
  fs.writeFileSync(f, Array.from({ length: 30 }, (_, i) => JSON.stringify({ type: 'assistant', timestamp: new Date(NOW - HOUR + i * 1000).toISOString(), sessionId: 'u', requestId: `u${i}`, message: { model: 'claude-sonnet-test', content: [] } })).join('\n') + '\n');
  r = run('keys');
  assert.deepEqual(r.c.rep.formatIssues, ['transcripts']);
  assert.match(r.page, /unknown usage fields: shiny_new_field ×3/);
  assert.match(r.md, /unknown usage fields: shiny_new_field ×3/);
});
