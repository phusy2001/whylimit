// Run: npm test   (or: node --import tsx --test test/*.test.ts)
// Uses a temporary fake home folder; never reads or writes your real ~/.claude.

import { setup, session, claudeJson, HOUR } from './fixtures';
import * as fs from 'fs';
import * as path from 'path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CalibPoint, Config, ViewModel } from '../src/types';
const home = setup(); // must run before WhyLimit modules are loaded

const NOW = Date.now();
const DAY = 24 * HOUR;
const projects = path.join(home, '.claude', 'projects');
const PROJECT = '-Users-me-work-app';
const PRICES = {
  'claude-sonnet-test': { inputTokens: 2, outputTokens: 10, promptCacheWriteTokens: 2.5, promptCacheWrite1hTokens: 4, promptCacheReadTokens: 0.1 },
  'claude-small-test': { inputTokens: 1, outputTokens: 5, promptCacheWriteTokens: 1.25, promptCacheWrite1hTokens: 2, promptCacheReadTokens: 0.1 },
};
claudeJson(home, {
  prices: PRICES,
  util: {
    fetchedAt: NOW - HOUR,
    five: { utilization: 40, resets_at: new Date(NOW + 2 * HOUR).toISOString() },
    week: { utilization: 50, resets_at: new Date(NOW + 3 * DAY).toISOString() },
  },
});

// Session 1 (this project, a few hours ago): start-up, a big Bash output, an automatic and a manual compaction.
const t0 = NOW - 3 * HOUR;
session(projects, PROJECT, 's1')
  .reply(t0, { write: 20000, out: 200 })
  .reply(t0 + 60e3, { read: 20000, write1h: 5000, out: 300, tools: [{ name: 'Bash', input: { command: 'npm test' }, resultChars: 14000 }] })
  .reply(t0 + 120e3, { read: 25300, write1h: 205000, out: 300, think: 100 })
  .compact(t0 + 180e3, 'auto', 230300, 20000)
  .reply(t0 + 240e3, { read: 20000, write: 1000, out: 100 })
  .compact(t0 + 300e3, 'manual', 21100, 15000)
  .reply(t0 + 360e3, { read: 15000, write: 500, out: 100 })
  .save();

// Session 2 (same project): a small-window model that auto-compacts at 120k.
session(projects, PROJECT, 's2')
  .reply(t0 + 400e3, { model: 'claude-small-test', write: 20000, out: 100 })
  .reply(t0 + 460e3, { model: 'claude-small-test', read: 20000, write: 100000, out: 100 })
  .compact(t0 + 520e3, 'auto', 120000, 15000)
  .reply(t0 + 580e3, { model: 'claude-small-test', read: 15000, write: 500, out: 100 })
  .save();

// Session 3 (another project, two days ago at noon): for the daily summaries.
const twoDaysAgoNoon = new Date(new Date(NOW - 2 * DAY).setHours(12, 0, 0, 0)).getTime();
session(projects, '-Users-me-other', 's3')
  .reply(twoDaysAgoNoon, { write: 30000, out: 500 })
  .reply(twoDaysAgoNoon + 60e3, { read: 30000, write: 2000, out: 500 })
  .save();

const a = require('../src/analyzer') as typeof import('../src/analyzer');
/** Tests pass only the settings a call reads. */
const conf = (o: any): Config => o;
/** Same for the panel: only the fields a case reads. */
const view = (o: any): ViewModel&{ scope: string } => o;
const { fiveHourBlocks, metricFor, detectSpike, projectMoves } = require('../src/report') as typeof import('../src/report');
const { estimateQuota, ingestAuto } = require('../src/quota') as typeof import('../src/quota');
const history = require('../src/history') as typeof import('../src/history');
const cs = require('../src/claude-state') as typeof import('../src/claude-state');

const close = (x: number, y: number, msg: string) => assert.ok(Math.abs(x - y) < 1e-9 * Math.max(1, Math.abs(y)), `${msg}: ${x} vs ${y}`);

test('prices: 1-hour cache writes and thinking use the table; unknown models fall back', () => {
  const P = a.priceOf('claude-sonnet-test');
  assert.equal(P.source, 'table');
  const p = a.parts({ cache_creation_input_tokens: 1000, cache_creation: { ephemeral_1h_input_tokens: 1000 }, output_tokens: 100, output_tokens_details: { thinking_tokens: 40 } }, P);
  close(p.cw, 1000 * 4e-6, 'cache write 1h');
  close(p.out, 100 * 10e-6, 'output');
  close(p.think, 40 * 10e-6, 'thinking');
  assert.equal(a.priceOf('claude-sonnet-test-20990101').source, 'table', 'date-suffixed id matches its entry');
  assert.equal(a.priceOf('mystery-model').source, 'fallback');
});

test('compactions: counted from records, automatic vs manual', () => {
  const R = a.analyze({ days: 1 });
  assert.equal(R.compactions, 3);
  assert.equal(R.autoCompact.n, 2);
});

test('daily summaries add up to the full analysis', () => {
  const R = a.analyze({ days: 3, lite: true });
  let total = 0, drivers = 0;
  for (const d of Object.values(R.lite!)) for (const x of Object.values(d)) {
    total += x.total; for (const v of Object.values(x.drivers)) drivers += v.cost;
  }
  close(total, R.total, 'total');
  close(drivers, Object.values(R.drivers).reduce((s, v) => s + v.cost, 0), 'drivers');
});

test('auto-compaction points: range, and a short tooltip line', () => {
  const pts = a.learnCompactPoints(30);
  assert.deepEqual(pts['claude-small-test'], { at: 120000, min: 120000, max: 120000, n: 1 });
  const { vi, en } = require('../src/i18n') as typeof import('../src/i18n');
  a.setLearnedLimits({ m: { at: 224e3, min: 210e3, max: 306e3, n: 7 } });
  const l = a.limitsFor('m');
  assert.deepEqual([l.fullK, l.minK, l.maxK, l.source], [224, 210, 306, 'default']);
  assert.equal(vi.status.tipLimits(100, 150, l), 'Vàng từ 100k, đỏ từ 150k (mặc định).'); // not lowered: no compaction note
  assert.equal(en.status.tipLimits(100, 150, l), 'Yellow from 100k, red from 150k (default).');
  a.setLearnedLimits({ m: 120e3 });
  assert.equal(vi.status.tipLimits(60, 90, a.limitsFor('m')), 'Vàng từ 60k, đỏ từ 90k (tự hạ: mô hình này từng tự nén ở ~120k).');
  a.setLearnedLimits({ m: { at: 125e3, min: 110e3, max: 140e3, n: 3 } });
  assert.equal(en.status.tipLimits(62, 94, a.limitsFor('m')), 'Yellow from 62k, red from 94k (lowered: this model has auto-compacted at 110k–140k).');
  a.setLearnedLimits({});
});

test('thresholds: lowered for a model that auto-compacts early, never raised, overridable', () => {
  a.setLearnedLimits(a.learnCompactPoints(30));
  const small = a.limitsFor('claude-small-test');
  assert.deepEqual([small.warn, small.alert, small.source], [60000, 90000, 'learned']);
  const big = a.limitsFor('claude-sonnet-test'); // auto-compacts at 230k: capped at the defaults
  assert.deepEqual([big.warn, big.alert, big.source], [100000, 150000, 'default']);
  a.setContextLimits(80, 0);
  const manual = a.limitsFor('claude-small-test');
  assert.equal(manual.warn, 80000);
  assert.ok(manual.alert >= 90000, 'red stays at least 10k above yellow');
  assert.equal(manual.source, 'manual');
  a.setContextLimits(0, 0);
});

test('quota: budget from a real figure, live estimate adds usage since', () => {
  const times: [number, number][] = [[NOW - 2 * HOUR, 10], [NOW - 30 * 60e3, 5]];
  const calib: CalibPoint[] = [{ t: NOW - HOUR, kind: 'auto', five: { pct: 40, resetsAt: NOW + 2 * HOUR }, week: null }];
  const Q = estimateQuota({ times, calib, now: NOW });
  close(Q.five!.budget!, 25, 'budget = 10 / 40%');
  close(Q.five!.livePct!, 60, '40% + 5/25');
  assert.equal(Q.five!.estimated, true);
});

test('quota: after a reset, usage counts from the reset time', () => {
  const resetsAt = NOW - HOUR;
  // history must cover the whole 5-hour window of the figure, so it starts earlier (cost 0)
  const times: [number, number][] = [[NOW - 8 * HOUR, 0], [NOW - 3 * HOUR, 10], [NOW - 30 * 60e3, 5]];
  const calib: CalibPoint[] = [{ t: NOW - 2 * HOUR, kind: 'auto', five: { pct: 40, resetsAt }, week: null }];
  const Q = estimateQuota({ times, calib, now: NOW });
  assert.equal(Q.five!.realPct, null);
  close(Q.five!.livePct!, 20, 'only the 5 after the reset, over a budget of 25');
  assert.equal(Q.five!.resetsAt, resetsAt + 5 * HOUR);
});

test('quota: a real figure is ingested once', () => {
  const util = cs.readClaudeState().util;
  const once = ingestAuto([], util, NOW);
  assert.equal(once!.length, 1);
  assert.equal(ingestAuto(once!, util, NOW), null);
  assert.equal(once![0].five!.pct, 40);
});

test('5-hour blocks: a block starts with the first request and lasts 5 hours', () => {
  const times: [number, number][] = [[0, 1], [HOUR, 1], [6 * HOUR, 2], [7 * HOUR, 2], [13 * HOUR, 3], [14 * HOUR, 1], [20 * HOUR, 1]];
  const f = fiveHourBlocks(times, 20 * HOUR + 60e3);
  assert.equal(f.enough, true);
  assert.equal(f.current!.start, 20 * HOUR);
  close(f.current!.ofPeak, 25, '1 of a heaviest block of 4');
});

test('spike: today far above a typical day, and above every recent day', () => {
  const noon = new Date(2026, 5, 15, 12).getTime();
  const day = (back: number, cost: number): [number, number] => [noon - back * 24 * HOUR, cost];
  const base = [day(1, 10), day(2, 12), day(3, 9), day(4, 11), day(5, 10), day(6, 8)];
  assert.equal(detectSpike([...base, day(0, 15)], noon), null, 'a normal day is no spike');
  const s = detectSpike([...base, day(0, 40)], noon);
  assert.ok(s && s.ratio > 3.5 && s.ratio < 4.5, 'about 4x the median');
  assert.equal(detectSpike([day(1, 10), day(2, 10), day(0, 90)], noon), null, 'fewer than 5 earlier days: too little to judge');
  assert.equal(detectSpike([...base, day(8, 100), day(9, 100), day(0, 40)], noon), null, 'not above every recent day: busy weeks stay quiet');
  assert.equal(detectSpike(null, noon), null);
});

test('project moves: shares and change against the period before; one project shows nothing', () => {
  assert.deepEqual(projectMoves({ '-Users-me-app': 10 }, {}, 10), []);
  const m = projectMoves({ '-Users-me-work-app': 60, '-Users-me-notes': 30, '-Users-me-new': 10 }, { '-Users-me-work-app': 30, '-Users-me-notes': 30 }, 100);
  assert.deepEqual(m.map((x) => x.project), ['work-app', 'me-notes', 'me-new']);
  close(m[0].pct!, 100, 'doubled');
  close(m[1].pct!, 0, 'unchanged');
  assert.equal(m[2].pct, null, 'new project');
  close(m[0].share, 60, 'share of total');
});

test('history: stores complete days once, and a range matches a direct analysis', () => {
  const file = path.join(home, 'daily.json');
  const first = history.update({ analyze: a.analyze, retentionDays: 30, now: NOW, file });
  assert.ok(first.added > 0);
  assert.equal(history.update({ analyze: a.analyze, retentionDays: 30, now: NOW, file }).added, 0);
  const from = new Date(new Date(twoDaysAgoNoon).setHours(0, 0, 0, 0)).getTime();
  const merged = history.range(first.data, from, from + DAY);
  const direct = a.analyze({ days: 1, offsetDays: (NOW - from - DAY) / DAY });
  close(merged!.total, direct.total, 'stored day vs direct');
  assert.ok(metricFor({ id: 'baseline' }, merged!)!.v > 0, 'summaries work with before/after measures');
});

test('extra data folders count toward usage, never toward the status bar', () => {
  const extra = path.join(home, 'other-machine');
  session(extra, '-Users-someone-else-app', 's9').reply(NOW - 10 * 60e3, { write: 50000, out: 100 }).save();
  const before = a.analyze({ days: 1, projectFilter: PROJECT }).requests;
  a.setDataRoots({ extra: [extra] });
  a.setProjectAlias('app');
  try {
    assert.equal(a.analyze({ days: 1, projectFilter: PROJECT }).requests, before + 1, 'matched by project folder name');
    const cur = a.currentContext(PROJECT);
    assert.notEqual(cur!.ctx, 50000, 'status bar ignores the newer extra session');
  } finally {
    a.setDataRoots({}); a.setProjectAlias('');
  }
});

test('retention: Claude Code default unless set in settings.json', () => {
  assert.deepEqual(cs.retention(), { days: 30, explicit: false });
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify({ cleanupPeriodDays: 90 }));
  assert.deepEqual(cs.retention(), { days: 90, explicit: true });
});

// ---------------------------------------------------------------- 0.3 additions
test('status bar: follows /model right away, ignores the words in ordinary messages', () => {
  const now = Date.now();
  session(projects, PROJECT, 's4')
    .reply(now - 60e3, { model: 'claude-sonnet-test', read: 50000, out: 100 })
    .modelSwitch(now - 30e3, 'claude-small-test')
    .mention(now - 20e3, 'please explain: Set model to `nonsense` means what?')
    .save();
  const s = a.currentContexts(PROJECT, 10 * 60e3).find((x) => x.sid === 's4');
  assert.equal(s!.ctx, 50000);
  assert.equal(s!.model, 'claude-small-test');
});

test('status bar: every session written in the last 10 minutes is listed', () => {
  const now = Date.now();
  session(projects, PROJECT, 's5').reply(now - 5 * 60e3, { read: 120000, out: 100 }).save();
  const sids = a.currentContexts(PROJECT, 10 * 60e3).map((x) => x.sid);
  assert.ok(sids.includes('s4') && sids.includes('s5'), sids.join(','));
});

test('first run: a folder never used with Claude Code shows all projects; summaries are built at once; welcome counts', () => {
  const engine = require('../src/engine') as typeof import('../src/engine');
  const daily = path.join(home, '.claude', 'whylimit', 'daily.json');
  fs.rmSync(daily, { force: true });
  const fresh = conf({ workspace: '/Users/me/brand-new', projectName: 'brand-new', scope: 'workspace', days: 7, extraDirs: [], warnK: 0, alertK: 0 });
  const res = engine.compute(fresh, { applied: [], dismissed: [], calib: [] });
  assert.equal(res.fellBack, true);
  assert.equal(res.scope, 'all');
  assert.ok(!res.rep.empty, 'all projects have data');
  assert.ok(fs.existsSync(daily), 'daily summaries built on the first panel load');
  assert.ok(engine.status(fresh, { calib: [] }).sessions.length > 0, 'status bar falls back too');
  const own = engine.compute(conf({ ...fresh, workspace: '/Users/me/work/app', projectName: 'app' }), { applied: [], dismissed: [], calib: [] });
  assert.deepEqual([own.fellBack, own.scope], [false, 'workspace']);
  const w = engine.welcome(conf({ extraDirs: [] }));
  assert.ok(w.sessions >= 3 && w.days >= 1);
  const { vi, en } = require('../src/i18n') as typeof import('../src/i18n');
  assert.match(en.welcome(w), new RegExp(`found ${w.sessions} Claude Code sessions`));
  assert.match(vi.fellBack('brand-new'), /brand-new chưa có phiên Claude Code nào/);
});

test('first run: no history page, and the quota note for signed-out (API key) users', () => {
  const { html } = require('../src/render') as typeof import('../src/render');
  const { en, vi } = require('../src/i18n') as typeof import('../src/i18n');
  const page = html(view({ rep: { empty: true, hasHistory: false }, t: en, scope: 'all', days: 7, projectName: 'x' }));
  assert.match(page, /No Claude Code history on this computer yet/);
  assert.match(page, /id="openSettings"/);
  assert.match(html(view({ rep: { empty: true, hasHistory: true }, t: vi, scope: 'all', days: 7, projectName: 'x' })), /Chưa có dữ liệu trong khoảng thời gian này/);
  const cs = require('../src/claude-state') as typeof import('../src/claude-state');
  assert.equal(cs.readClaudeState().signedIn, false, 'the test ~/.claude.json has no account record');
  assert.match(en.quotaApiKey, /no 5-hour or weekly limit/);
});

test('chunked reading: lines across 1 MB chunks, multi-byte characters on the boundary, no final newline', () => {
  const f = path.join(home, 'lines.txt');
  const first = 'a'.repeat((1 << 20) - 1) + 'ệ'; // 'ệ' is 3 bytes and straddles the first chunk boundary
  const lines = [first, '', 'tiếng Việt ✓', 'x'.repeat(3 << 20), 'last line without newline'];
  fs.writeFileSync(f, lines.join('\n'));
  const got: string[] = [];
  a.forEachLine(f, (l) => got.push(l));
  assert.deepEqual(got, lines);
});

test('engine status: levels use each session\'s own model thresholds', () => {
  const engine = require('../src/engine') as typeof import('../src/engine');
  const res = engine.status(conf({ workspace: '/Users/me/work/app', projectName: 'app', scope: 'workspace', extraDirs: [], warnK: 0, alertK: 0 }), { calib: [] });
  const s4 = res.sessions.find((x) => x.sid === 's4'); // small model (learned 60k/90k), 50k → ok
  const s5 = res.sessions.find((x) => x.sid === 's5'); // sonnet (defaults 100k/150k), 120k → warn
  assert.deepEqual([s4!.lim.warn, s4!.level], [60000, 'ok']);
  assert.deepEqual([s5!.lim.warn, s5!.level], [100000, 'warn']);
});

test('done detection: exact marker, wording fallback, and MCP turned off in Claude Code', () => {
  const engine = require('../src/engine') as typeof import('../src/engine');
  const { RULE_MARKER } = require('../src/report') as typeof import('../src/report');
  const ws = path.join(home, 'ws');
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'CLAUDE.md'), `- Some rule about shells ${RULE_MARKER('bash')}\n- Keep responses concise.\n`);
  claudeJson(home, { prices: PRICES, projects: { [ws]: { disabledMcpServers: ['claude.ai Atlassian'] } } });
  const rep: any = { actions: [{ id: 'bash' }, { id: 'assistant' }, { id: 'read' }, { id: 'mcp', server: 'claude_ai_Atlassian' }] };
  const found = engine.detectDone({ workspace: ws }, rep, { latestBaseline: null }, [], []);
  const by = Object.fromEntries(found.map((x) => [x.key, x.how]));
  assert.deepEqual(by, { bash: 'marker', assistant: 'wording', 'mcp:claude_ai_Atlassian': 'settings' });
  assert.equal(engine.detectDone({ workspace: ws }, rep, { latestBaseline: null }, [], ['bash', 'assistant', 'mcp:claude_ai_Atlassian']).length, 0, 'dismissed stay dismissed');
});

test('before/after: no verdict with too few replies on either side', () => {
  const { beforeAfter, MIN_REQUESTS } = require('../src/report') as typeof import('../src/report');
  const mk = (n: number, long: number) => ({ requests: n, total: 100, cacheReadByCtx: { long }, drivers: {}, baseline: { sum: 0, n: 0 }, model: {}, routine: {} });
  assert.equal(beforeAfter({ id: 'compact' }, mk(MIN_REQUESTS - 1, 50), mk(100, 10))!.verdict, 'insufficient');
  const ok = beforeAfter({ id: 'compact' }, mk(100, 50), mk(100, 10));
  assert.deepEqual([ok!.verdict, ok!.nBefore, ok!.nAfter], ['better', 100, 100]);
});

test('format check: warns when replies lack usage fields', () => {
  const engine = require('../src/engine') as typeof import('../src/engine');
  assert.deepEqual(engine.formatIssues({ format: { assistant: 100, usable: 100 } }), []);
  assert.ok(engine.formatIssues({ format: { assistant: 100, usable: 10 } }).includes('transcripts'));
});

test.after(() => fs.rmSync(home, { recursive: true, force: true }));
