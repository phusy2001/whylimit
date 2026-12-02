// Claude Code's own cost-state records, the newest version and unknown usage keys: how WhyLimit cross-checks its numbers
// (token and cost gaps), prices models the table lacks, and says so when something does not add up.
import { setup, session, claudeJson, HOUR } from './fixtures';
import * as fs from 'fs';
import * as path from 'path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const home = setup(); // must run before WhyLimit modules are loaded

const NOW = Date.now();
const projects = path.join(home, '.claude', 'projects');
const a = require('../src/analyzer') as typeof import('../src/analyzer');
const engine = require('../src/engine') as typeof import('../src/engine');
const I = require('../src/i18n') as typeof import('../src/i18n');
const { keepLast, settle } = require('../src/analyzer/coststate') as typeof import('../src/analyzer/coststate');
const { models: modelList } = require('../src/i18n/helpers') as typeof import('../src/i18n/helpers');
const { loadFile } = require('../src/analyzer/parse') as typeof import('../src/analyzer/parse');
const TABLE = { inputTokens: 3, outputTokens: 15, promptCacheWriteTokens: 4, promptCacheWrite1hTokens: 6, promptCacheReadTokens: 0.3 };
claudeJson(home, { prices: { 'claude-sonnet-test': TABLE } });

// One reply = $1.453 at the table's prices and $1.428 at the fixed fallback's; a session is one such reply unless `n` says more.
const TOK = { in: 1000, out: 50000, cr: 1_000_000, cw5: 100000 };
const tableCost = (t = TOK) => (t.in * 3 + t.out * 15 + t.cr * 0.3 + t.cw5 * 4) / 1e6;
const W = (3000 + 750000 + 300000 + 375000) / 1e6; // the same reply at the fallback's ratios, scale 1
const analyze = (project: string, days = 3) => a.analyze({ days, projectFilter: project });

interface Opt { model?: string; n?: number; cs?: false | { k?: number; tokens?: number; unknown?: boolean; spaced?: boolean; cost?: number }; speed?: string; version?: string; extra?: Record<string, unknown>; at?: number }
/** A session of n replies; its cost-state says what Claude Code would (tokens x `tokens`, cost = tokens priced at the table x `k`). */
function make(project: string, sid: string, { model = 'claude-sonnet-test', n = 1, cs = {}, speed, version, extra, at = NOW - 2 * HOUR }: Opt = {}) {
  const s = session(projects, project, sid);
  for (let i = 0; i < n; i++) s.reply(at + i * 60e3, { model, input: TOK.in, out: TOK.out, read: TOK.cr, write: TOK.cw5, speed, version, extra });
  if (cs) {
    const m = cs.tokens ?? 1;
    const t = { in: TOK.in * n, out: TOK.out * n * m, cr: TOK.cr * n, cw5: TOK.cw5 * n };
    s.costState({ models: { [model]: { ...t, cost: cs.cost ?? tableCost(t) * (cs.k ?? 1) } }, unknown: cs.unknown, spaced: cs.spaced });
  }
  return s.save();
}
/** Three sessions with their cost-state; `opt(i)` adjusts each. */
const three = (project: string, opt: (i: number) => Opt = () => ({})) => [0, 1, 2].forEach((i) => make(project, `s${i}`, opt(i)));

test('cost-state records are parsed, with compact or spaced JSON; the last one of a session is its total', () => {
  for (const spaced of [false, true]) {
    const s = session(projects, '-cs-parse' + spaced, 's');
    s.reply(NOW - HOUR, { input: 1, out: 1 });
    s.costState({ models: { 'claude-sonnet-test': { in: 10, out: 20, cr: 30, cw5: 40, cw1h: 5, cost: 1 } }, total: 1, spaced });
    s.costState({ models: { 'claude-sonnet-test': { in: 100, out: 200, cr: 300, cw5: 400, cw1h: 50, cost: 2 }, 'claude-haiku-test': { cost: 0.5 } }, total: 2.5, unknown: true, spaced });
    s.save();
    assert.equal(fs.readFileSync(s.file, 'utf8').includes('"type": "cost-state"'), spaced);
    const F = loadFile(s.file, fs.statSync(s.file).mtimeMs);
    assert.equal(F.costStates.length, 1, 'one record per session');
    const c = F.costStates[0];
    assert.equal(c.cost, 2.5);
    assert.equal(c.unknownCost, true);
    assert.deepEqual(c.models['claude-sonnet-test'], { in: 100, out: 200, cr: 300, cw5: 400, cw1h: 50, cost: 2 });
  }
  // A record that is not valid or has no session is ignored, never an error.
  const f = path.join(projects, '-cs-parse-bad', 's.jsonl');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, ['{"type":"cost-state","totalCostUSD":3}', '{"type":"cost-state","sessionId":"x","modelUsage":{"m":5,"n":null}}', '{"type":"cost-state", broken'].join('\n') + '\n');
  const F = loadFile(f, 1);
  assert.deepEqual(F.costStates.map((c) => c.session), ['x']);
  assert.deepEqual(F.costStates[0].models, {});
});

test('cost-state without a 5-minute/1-hour split counts all cache writes as 5-minute', () => {
  const f = path.join(projects, '-cs-nosplit', 's.jsonl');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ type: 'cost-state', sessionId: 's', totalCostUSD: 1, modelUsage: { m: { inputTokens: 1, cacheCreationInputTokens: 70, costUSD: 1 } } }) + '\n');
  assert.deepEqual(loadFile(f, 2).costStates[0].models.m, { in: 1, out: 0, cr: 0, cw5: 70, cw1h: 0, cost: 1, noSplit: true });
});

test('reconciliation: our tokens and cost match Claude Code\'s own totals, so there is nothing to report', () => {
  three('-cs-match');
  const R = analyze('-cs-match');
  assert.ok(R.reconcile);
  assert.equal(R.reconcile.sessions, 3);
  assert.ok(R.reconcile.tokenGap < 1e-9 && R.reconcile.costGap < 1e-9);
  assert.ok(Math.abs(R.reconcile.theirCost - 3 * tableCost()) < 1e-9);
  assert.deepEqual(engine.formatIssues(R), []);
});

test('reconciliation: a token mismatch is reported as a parsing problem, not a price problem', () => {
  three('-cs-tokens', () => ({ cs: { tokens: 2 } })); // Claude Code counts twice the output we see
  const R = analyze('-cs-tokens');
  assert.ok(R.reconcile && R.reconcile.tokenGap > 0.15);
  const issues = engine.formatIssues(R);
  assert.ok(issues.includes('reconcileTokens'));
  assert.ok(!issues.includes('reconcileCost'), 'the cost gap follows from the tokens, so only one issue');
  assert.deepEqual(R.reconcile.worst.map((w) => w[0]), ['claude-sonnet-test']);
});

test('reconciliation: same tokens but a different cost is reported as a price problem; fast mode is mentioned only if it was used', () => {
  three('-cs-cost', () => ({ cs: { k: 1.5 } }));
  let R = analyze('-cs-cost');
  assert.ok(R.reconcile && R.reconcile.tokenGap < 1e-9 && R.reconcile.costGap > 0.3);
  const issues = engine.formatIssues(R);
  assert.ok(issues.includes('reconcileCost') && !issues.includes('reconcileTokens'));
  assert.equal(R.format.nonStandardSpeed, 0);
  let msg = I.formatMessages({ formatIssues: ['reconcileCost'], formatInfo: engine.formatInfo(R) }, I.en)[0];
  assert.match(msg, /33%/);
  assert.doesNotMatch(msg, /fast mode/);

  three('-cs-fast', (i) => ({ cs: { k: 1.5 }, speed: i ? 'fast' : 'standard' }));
  R = analyze('-cs-fast');
  assert.equal(R.format.nonStandardSpeed, 2);
  msg = I.formatMessages({ formatIssues: ['reconcileCost'], formatInfo: engine.formatInfo(R) }, I.en)[0];
  assert.match(msg, /67% of replies did not run in standard speed \(e\.g\. fast mode\), which may be priced differently/);
});

test('reconciliation: small gaps, too little data and sessions partly outside the window raise nothing', () => {
  three('-cs-small', () => ({ cs: { k: 1.07 } })); // a plain session on real data already differs by 5-9%
  assert.deepEqual(engine.formatIssues(analyze('-cs-small')), []);

  [0, 1].forEach((i) => make('-cs-few', `s${i}`, { cs: { k: 3 } }));
  const few = analyze('-cs-few');
  assert.equal(few.reconcile?.sessions, 2);
  assert.deepEqual(engine.formatIssues(few), [], 'two sessions are not enough to judge');

  three('-cs-partial');
  make('-cs-partial', 'old', { n: 2, at: NOW - 5 * 24 * HOUR, cs: { k: 9 } }); // started before the 3-day window
  const R = analyze('-cs-partial');
  assert.equal(R.reconcile?.sessions, 3, 'the session cut by the window is left out');
  assert.deepEqual(engine.formatIssues(R), []);
  assert.equal(analyze('-cs-partial', 10).reconcile?.sessions, 4, 'a wider window holds it whole');
});

test('reconciliation: sub-agent transcripts in a sub-folder count towards their session', () => {
  const s = session(projects, '-cs-sub', 'main');
  s.reply(NOW - 2 * HOUR, { input: TOK.in, out: TOK.out, read: TOK.cr, write: TOK.cw5 });
  const both = { in: TOK.in * 2, out: TOK.out * 2, cr: TOK.cr * 2, cw5: TOK.cw5 * 2 };
  s.costState({ models: { 'claude-sonnet-test': { ...both, cost: tableCost(both) } } }).save();
  const sub = session(path.join(projects, '-cs-sub', 'main', 'subagents'), '.', 'main'); // same sessionId, in a sub-folder
  sub.reply(NOW - 2 * HOUR + 5e3, { input: TOK.in, out: TOK.out, read: TOK.cr, write: TOK.cw5, side: true }).save();
  const R = analyze('-cs-sub');
  assert.equal(R.requests, 2);
  assert.equal(R.reconcile?.sessions, 1);
  assert.ok(R.reconcile.tokenGap < 1e-9 && R.reconcile.costGap < 1e-9, 'main plus sub-agent equals Claude Code\'s total for the session');
});

test('a model missing from the table is priced from cost-state: the median over sessions, whichever file is read first', () => {
  const scales = [1, 2, 6];
  const mk = (project: string, order: number[]) => order.forEach((k, i) => make(project, `d${i}`, { model: 'claude-novel-1', cs: { cost: scales[k] * W } }));
  mk('-cs-der-a', [0, 1, 2]);
  mk('-cs-der-b', [2, 1, 0]);
  for (const p of ['-cs-der-a', '-cs-der-b']) {
    const R = analyze(p);
    assert.ok(Math.abs(R.total - 3 * 2 * W) < 1e-9, `${p}: every request at the median scale (2), not at its own session's`);
    assert.equal(R.priceFallback.share, 0);
    assert.deepEqual(R.priceDerived.models, ['claude-novel-1']);
    assert.ok(Math.abs(R.priceDerived.cost - R.total) < 1e-9);
    assert.ok(!engine.formatIssues(R).includes('priceFallback'));
    assert.ok(a.priceOf('claude-novel-1').source === 'derived');
  }
  // The cache follows the samples: the same model with other cost-states in another project is priced differently, and back.
  make('-cs-der-c', 'c0', { model: 'claude-novel-1', cs: { cost: 4 * W } });
  assert.ok(Math.abs(analyze('-cs-der-c').total - 4 * W) < 1e-9);
  assert.ok(Math.abs(analyze('-cs-der-a').total - 6 * W) < 1e-9);
});

test('a model the table has is priced from the table, whatever cost-state says; with neither it is a fallback', () => {
  three('-cs-table', () => ({ cs: { k: 5 } }));
  const R = analyze('-cs-table');
  assert.ok(Math.abs(R.total - 3 * tableCost()) < 1e-9);
  assert.deepEqual(R.priceDerived, { cost: 0, models: [] });
  make('-cs-fallback', 'f', { model: 'claude-future-9', cs: false });
  const F = analyze('-cs-fallback');
  assert.ok(Math.abs(F.total - W) < 1e-9);
  assert.equal(a.priceOf('claude-future-9').source, 'fallback');
});

test('the fallback warning needs a real share of the cost and enough money, and names the models', () => {
  make('-cs-fb-big', 'f', { model: 'claude-future-9', cs: false });
  const big = analyze('-cs-fb-big');
  assert.equal(big.priceFallback.share, 1);
  assert.deepEqual(big.priceFallback.models, ['claude-future-9']);
  assert.ok(engine.formatIssues(big).includes('priceFallback'));
  assert.match(I.formatMessages({ formatIssues: ['priceFallback'], formatInfo: engine.formatInfo(big) }, I.en)[0], /100% of the cost .* claude-future-9 is not in Claude Code's price table/);

  const tiny = session(projects, '-cs-fb-tiny', 't').reply(NOW - HOUR, { model: 'claude-future-9', input: 100, out: 100 }).save();
  const T = analyze('-cs-fb-tiny');
  assert.equal(T.priceFallback.share, 1);
  assert.ok(!engine.formatIssues(T).includes('priceFallback'), 'under $1: too little to warn about');
  assert.ok(tiny);

  make('-cs-fb-small', 'm', { n: 30, cs: false });
  make('-cs-fb-small', 'f', { model: 'claude-future-9', cs: false });
  const S = analyze('-cs-fb-small');
  assert.ok(S.priceFallback.share > 0.02 && S.priceFallback.share < 0.1);
  assert.ok(S.priceFallback.cost >= 1 && !engine.formatIssues(S).includes('priceFallback'), 'a few percent is not worth a warning');
});

test('a ~/.claude.json that is recognised but has no prices is reported when there is usage', () => {
  const file = path.join(home, '.claude.json');
  const original = fs.readFileSync(file, 'utf8');
  try {
    claudeJson(home, { prices: {}, projects: { '/x': {} } });
    make('-cs-notable', 'n', { model: 'claude-future-9', cs: false });
    const R = analyze('-cs-notable');
    const issues = engine.formatIssues(R);
    assert.ok(issues.includes('priceTable'));
    assert.ok(!issues.includes('claudeJson') && !issues.includes('priceFallback'), 'one message about the price table, not three');
    assert.deepEqual(engine.formatIssues({ format: { assistant: 0, usable: 0 }, requests: 0 }), [], 'no usage, nothing to price');
  } finally { fs.writeFileSync(file, original); }
  assert.ok(!engine.formatIssues(analyze('-cs-match')).includes('priceTable'));
});

test('a model Claude Code itself has no price for is reported, with the model', () => {
  const s = make('-cs-unknown', 'u', { cs: false });
  s.costState({ models: { 'claude-sonnet-test': { in: 1, out: 1, cost: 0 } }, unknown: true }).save();
  make('-cs-unknown', 'ok', { cs: { unknown: false } });
  const R = analyze('-cs-unknown');
  assert.deepEqual(R.unknownCost, { sessions: 1, models: ['claude-sonnet-test'] });
  assert.ok(engine.formatIssues(R).includes('unknownCost'));
  assert.match(I.formatMessages({ formatIssues: ['unknownCost'], formatInfo: engine.formatInfo(R) }, I.en)[0], /no price for claude-sonnet-test/);
  // Out of scope (the session lies outside the window): not reported.
  make('-cs-stale', 'o', { at: NOW - 20 * 24 * HOUR, cs: { unknown: true } });
  assert.equal(analyze('-cs-stale').unknownCost.sessions, 0);
});

test('the newest Claude Code version is recorded (numerically) and quoted in the warnings', () => {
  const s = session(projects, '-cs-version', 'v');
  ['2.1.9', '2.1.10', '2.0.99'].forEach((version, i) => s.reply(NOW - HOUR + i * 1000, { version }));
  s.reply(NOW - HOUR + 5000); // no version field
  s.save();
  const R = analyze('-cs-version');
  assert.equal(R.format.version, '2.1.10');
  const msg = I.formatMessages({ formatIssues: ['transcripts'], formatInfo: engine.formatInfo(R) }, I.en)[0];
  assert.match(msg, /\(Claude Code 2\.1\.10\)$/);
  assert.equal(analyze('-cs-none').format.version, '');
});

test('usage keys WhyLimit does not know are counted, and shown only inside a warning', () => {
  make('-cs-keys', 'k1', { cs: false, extra: { brand_new: 1, other_new: { x: 1 } } });
  make('-cs-keys', 'k2', { cs: false, extra: { brand_new: 2 } });
  make('-cs-keys', 'k3', { cs: false });
  const R = analyze('-cs-keys');
  assert.deepEqual(R.format.unknownKeys, { brand_new: 2, other_new: 1 }, 'the known keys (cache_creation, speed, ...) are not counted');
  assert.deepEqual(engine.formatIssues(R), [], 'on its own it is not a warning');
  assert.deepEqual(engine.formatInfo(R).keys, [['brand_new', 2], ['other_new', 1]]);
  const msg = I.formatMessages({ formatIssues: ['transcripts'], formatInfo: engine.formatInfo(R) }, I.en)[0];
  assert.match(msg, /unknown usage fields: brand_new ×2, other_new ×1/);
  assert.deepEqual(analyze('-cs-match').format.unknownKeys, {});
});

test('replies not in standard speed are counted; standard, missing and null speed are not', () => {
  const s = session(projects, '-cs-speed', 'sp');
  s.reply(NOW - HOUR, { speed: 'fast' }).reply(NOW - HOUR + 1000, { speed: 'standard' }).reply(NOW - HOUR + 2000, {}).reply(NOW - HOUR + 3000, { speed: 'turbo' });
  s.reply(NOW - HOUR + 4000, { extra: { speed: null } }).save();
  const R = analyze('-cs-speed');
  assert.equal(R.format.nonStandardSpeed, 2);
  assert.equal(R.format.usable, 5);
  assert.equal(engine.formatInfo(R).fastShare, 0.4);
});

test('every message of every language is complete for any facts', () => {
  const infos = [
    { version: '', models: [], fallbackShare: 0, fastShare: 0, tokenGap: 0, costGap: 0, worst: [], unknownCostModels: [], keys: [] },
    { version: '2.1.334', models: ['m1', 'm2', 'm3', 'm4'], fallbackShare: 0.42, fastShare: 0.3, tokenGap: 0.2, costGap: 0.4, worst: ['m1', 'm2'], unknownCostModels: ['m9'], keys: [['k', 3]] as [string, number][] },
  ];
  for (const [code, t] of Object.entries(I.LANGS)) {
    for (const info of infos) {
      const all = Object.keys(t.formatIssue);
      assert.deepEqual(all.sort(), ['claudeJson', 'priceFallback', 'priceTable', 'reconcileCost', 'reconcileTokens', 'transcripts', 'unknownCost']);
      for (const m of I.formatMessages({ formatIssues: all, formatInfo: info }, t)) assert.doesNotMatch(m, /undefined|NaN|\[object|Infinity/, `${code}: ${m}`);
    }
    assert.deepEqual(I.formatMessages({ formatIssues: ['noSuchIssue'] }, t), [], 'an unknown issue id is skipped');
  }
});

// ---------------------------------------------------------------- hardening against real-data differences
const M = 'claude-sonnet-test';
const BOTH = { in: TOK.in, out: TOK.out, cr: TOK.cr, cw5: 60000, cw1h: 40000 }; // 100k cache writes, 40k of them 1-hour
const bothCost = (BOTH.in * 3 + BOTH.out * 15 + BOTH.cr * 0.3 + BOTH.cw5 * 4 + BOTH.cw1h * 6) / 1e6;
const reply = (s: ReturnType<typeof session>, t: number, o: Record<string, unknown> = {}) => s.reply(t, { input: BOTH.in, out: BOTH.out, read: BOTH.cr, write: BOTH.cw5, write1h: BOTH.cw1h, ...o });

test('a cost-state row without the cache-write split is compared with our cache writes added together', () => {
  // Claude Code lists 100k cache writes without saying 40k were 1-hour; we know the split. The token gap must not see the difference.
  const flat = { ...BOTH, cw5: BOTH.cw5 + BOTH.cw1h, cw1h: 0 };
  reply(session(projects, '-cs-flat', 'a'), NOW - 2 * HOUR).costState({ models: { [M]: { ...flat, cost: bothCost, nosplit: true } } }).save();
  const R = analyze('-cs-flat');
  assert.ok(R.reconcile && R.reconcile.sessions === 1);
  assert.ok(R.reconcile.tokenGap < 1e-9 && R.reconcile.costGap < 1e-9, `${R.reconcile.tokenGap} ${R.reconcile.costGap}`);
  // The same row with the split is compared as it is (and agrees too); a row that lies about the split shows a gap.
  reply(session(projects, '-cs-split', 'a'), NOW - 2 * HOUR).costState({ models: { [M]: { ...BOTH, cost: bothCost } } }).save();
  assert.ok(analyze('-cs-split').reconcile!.tokenGap < 1e-9);
  reply(session(projects, '-cs-lie', 'a'), NOW - 2 * HOUR).costState({ models: { [M]: { ...BOTH, cw5: BOTH.cw5 + BOTH.cw1h, cw1h: 0, cost: bothCost } } }).save();
  assert.ok(analyze('-cs-lie').reconcile!.tokenGap > 0.01, 'with the split present, a different split is a real difference');
});

test('derived prices prefer rows with the cache-write split over rows without it', () => {
  const rows = [{ nosplit: false, k: 2 }, { nosplit: true, k: 10 }, { nosplit: true, k: 10 }];
  rows.forEach((r, i) => {
    const t = { in: TOK.in, out: TOK.out, cr: TOK.cr, cw5: TOK.cw5 };
    session(projects, '-cs-der-split', `d${i}`).reply(NOW - 2 * HOUR, { model: 'claude-novel-5', input: t.in, out: t.out, read: t.cr, write: t.cw5 })
      .costState({ models: { 'claude-novel-5': { ...t, cost: r.k * W, nosplit: r.nosplit } } }).save();
  });
  assert.ok(Math.abs(analyze('-cs-der-split').total - 3 * 2 * W) < 1e-9, 'scale 2 (the row with a split), not the median 10 of all rows');
  // With no row that has the split, the rows without it are still used.
  const only = session(projects, '-cs-der-flat', 'd').reply(NOW - 2 * HOUR, { model: 'claude-novel-6', input: TOK.in, out: TOK.out, read: TOK.cr, write: TOK.cw5 });
  only.costState({ models: { 'claude-novel-6': { ...TOK, cost: 4 * W, nosplit: true } } }).save();
  assert.ok(Math.abs(analyze('-cs-der-flat').total - 4 * W) < 1e-9);
});

test('the last record of a session without models falls back to the latest earlier record that has models', () => {
  // end to end: the empty last record (with the larger total) does not remove the session from the comparison
  reply(session(projects, '-cs-empty', 'a'), NOW - 2 * HOUR).costState({ models: { [M]: { ...BOTH, cost: bothCost } } }).costState({ models: {}, total: bothCost + 1 }).save();
  let R = analyze('-cs-empty');
  assert.ok(R.reconcile && R.reconcile.sessions === 1 && R.reconcile.tokenGap < 1e-9 && R.reconcile.costGap < 1e-9);
  assert.ok(Math.abs(R.reconcile.theirCost - bothCost) < 1e-9, 'the earlier record\'s cost');
  // a session whose records all lack models is left out of reconciliation and of unknownCost
  session(projects, '-cs-empty-only', 'a').reply(NOW - 2 * HOUR, { input: 1, out: 1 }).costState({ models: {}, total: 2, unknown: true }).save();
  R = analyze('-cs-empty-only');
  assert.equal(R.reconcile, null);
  assert.deepEqual(R.unknownCost, { sessions: 0, models: [] });
  // the unit: any order of records, and the running flag of the last one survives
  const rec = (cost: number, withModels: boolean, running = false) => ({ session: 's', cost, unknownCost: false, models: withModels ? { [M]: { ...TOK, cw1h: 0, cost } } : {}, ...(running && { running }) });
  for (const order of [[rec(1, true), rec(3, false)], [rec(3, false), rec(1, true)], [rec(1, true), rec(2, true), rec(3, false)], [rec(2, true), rec(3, false), rec(1, true)]]) {
    const m = new Map(); order.forEach((r) => keepLast(m, r as never));
    const got = settle(m.values()).get('s');
    assert.ok(got && Object.keys(got.models).length === 1, 'a record with models is used');
    assert.equal(got.cost, order.length === 3 ? 2 : 1, 'the latest (largest) one that has models');
  }
  const m = new Map(); keepLast(m, rec(1, true) as never); keepLast(m, rec(3, false, true) as never);
  assert.equal(settle(m.values()).get('s')!.running, true);
  const none = new Map(); keepLast(none, rec(3, false) as never);
  assert.equal(settle(none.values()).size, 0);
});

test('derived prices do not depend on the window: current, previous and quota-length analyses price a model alike', () => {
  const novel = (sid: string, ageDays: number, scale: number, mtimeDaysAgo = 0) => {
    make('-cs-win', sid, { model: 'claude-novel-win', at: NOW - ageDays * 24 * HOUR, cs: { cost: scale * W } });
    const f = path.join(projects, '-cs-win', sid + '.jsonl');
    if (mtimeDaysAgo) { const t = new Date(NOW - mtimeDaysAgo * 24 * HOUR); fs.utimesSync(f, t, t); }
  };
  novel('a', 0.1, 1);       // this period
  novel('b', 4.9, 3); novel('c', 5.1, 3); // the period before
  novel('d', 20, 9);        // only the 30-day analysis sees it
  novel('e', 70, 1000, 70); // older than the loader's limit: used for nothing
  // median of 1, 3, 3, 9 = 3 for every window; the window of the analysis only decides which requests are costed
  const priced = (o: { days: number; offsetDays?: number }) => a.analyze({ ...o, projectFilter: '-cs-win' });
  const cur = priced({ days: 3 }), prev = priced({ days: 3, offsetDays: 3 }), quota = priced({ days: 14 }), month = priced({ days: 30 });
  for (const [R, n] of [[cur, 1], [prev, 2], [quota, 3], [month, 4]] as const) {
    assert.equal(R.requests, n);
    assert.ok(Math.abs(R.total - n * 3 * W) < 1e-9, `${n} requests at scale 3: ${R.total / W}`);
  }
  assert.equal(a.priceOf('claude-novel-win').source, 'derived');
  assert.ok(Math.abs(a.priceOf('claude-novel-win').in * 1e6 - 3 * 3) < 1e-9, 'scale 3 on the fallback\'s $3 per million input tokens');
});

test('reconciliation compares only the models both sides have; the rest is reported separately', () => {
  const t = { ...TOK };
  const row = (cost: number, extra = {}) => ({ ...t, cost, ...extra });
  // Claude Code also counted a background model (titles) our replies never used, and we saw a model it did not list.
  session(projects, '-cs-lone', 'a').reply(NOW - 2 * HOUR, { input: t.in, out: t.out, read: t.cr, write: t.cw5 })
    .reply(NOW - 2 * HOUR + 1000, { model: 'claude-ours-only', input: 5000, out: 5000 })
    .costState({ models: { [M]: row(tableCost(t)), 'claude-haiku-bg': { in: 100, out: 100, cost: 0.5 } } }).save();
  let R = analyze('-cs-lone');
  const rc = R.reconcile!;
  assert.equal(rc.sessions, 1);
  assert.ok(rc.tokenGap < 1e-9 && rc.costGap < 1e-9, 'the unmatched models are in neither gap');
  assert.ok(Math.abs(rc.theirCost - tableCost(t)) < 1e-9 && Math.abs(rc.ourCost - tableCost(t)) < 1e-9);
  assert.deepEqual(rc.worst, []);
  assert.deepEqual(rc.onlyTheirs.models, ['claude-haiku-bg']);
  assert.ok(Math.abs(rc.onlyTheirs.cost - 0.5) < 1e-9);
  assert.deepEqual(engine.formatIssues(R), []);
  // several sessions: costs add up, the biggest model first
  session(projects, '-cs-lone2', 'a').reply(NOW - 2 * HOUR, { input: t.in, out: t.out, read: t.cr, write: t.cw5 })
    .costState({ models: { [M]: row(tableCost(t)), 'claude-b': { in: 1, cost: 0.1 }, 'claude-a': { in: 1, cost: 0.1 }, 'claude-c': { in: 1, cost: 2 } } }).save();
  session(projects, '-cs-lone2', 'b').reply(NOW - 2 * HOUR, { input: t.in, out: t.out, read: t.cr, write: t.cw5 })
    .costState({ models: { [M]: row(tableCost(t)), 'claude-a': { in: 1, cost: 0.1 } } }).save();
  R = analyze('-cs-lone2');
  assert.deepEqual(R.reconcile!.onlyTheirs.models, ["claude-c", "claude-a", "claude-b"]);
  assert.ok(Math.abs(R.reconcile!.onlyTheirs.cost - 2.3) < 1e-9);
  // no model in common: nothing to compare
  session(projects, '-cs-lone3', 'a').reply(NOW - 2 * HOUR, { model: 'claude-ours-only', input: 10, out: 10 }).costState({ models: { 'claude-other': { in: 1, cost: 1 } } }).save();
  const none = analyze('-cs-lone3').reconcile!;
  assert.ok(none.tokenGap === 0 && none.costGap === 0 && none.theirCost === 0);
  assert.deepEqual(none.onlyTheirs.models, ['claude-other']);
});

test('the web-search fee is left out of Claude Code\'s cost before comparing', () => {
  const t = { ...TOK };
  const mk = (project: string, web: number, fee: number) => session(projects, project, 'a').reply(NOW - 2 * HOUR, { input: t.in, out: t.out, read: t.cr, write: t.cw5 })
    .costState({ models: { [M]: { ...t, cost: tableCost(t) + fee, web } } }).save();
  mk('-cs-web', 3, 0.03);
  const R = analyze('-cs-web');
  assert.ok(R.reconcile!.costGap < 1e-9, 'three searches at $0.01 each are not tokens');
  assert.ok(Math.abs(R.reconcile!.theirCost - tableCost(t)) < 1e-9);
  mk('-cs-web-none', 0, 0.03); // the same extra cost with no search to explain it stays a gap
  assert.ok(analyze('-cs-web-none').reconcile!.costGap > 0.01);
  // never negative, and the loader keeps the count
  const f = path.join(projects, '-cs-web-parse', 's.jsonl');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ type: 'cost-state', sessionId: 's', totalCostUSD: 0.01, modelUsage: { m: { inputTokens: 1, webSearchRequests: 4, costUSD: 0.01 } } }) + '\n');
  assert.equal(loadFile(f, 3).costStates[0].models.m.web, 4);
});

test('a session that is still running is not compared: a reply after its last cost-state leaves it out', () => {
  three('-cs-run');
  const run = (name: string, build: (s: ReturnType<typeof session>) => void) => { const s = session(projects, '-cs-run', name); build(s); s.save(); };
  const cs = (s: ReturnType<typeof session>) => s.costState({ models: { [M]: { ...TOK, cost: tableCost() } } });
  const rep = (s: ReturnType<typeof session>, t: number, o = {}) => s.reply(t, { input: TOK.in, out: TOK.out, read: TOK.cr, write: TOK.cw5, ...o });
  run('running', (s) => { cs(rep(s, NOW - 2 * HOUR)); rep(s, NOW - HOUR); });       // a reply after the record
  let R = analyze('-cs-run');
  assert.equal(R.reconcile?.sessions, 3, 'the running session is out');
  assert.ok(R.reconcile!.tokenGap < 1e-9, 'it would have shown a token gap');
  run('sub', (s) => { cs(rep(s, NOW - 2 * HOUR)); rep(s, NOW - HOUR, { side: true }); }); // a sub-agent reply does not make it running
  run('again', (s) => { cs(rep(s, NOW - 2 * HOUR)); rep(s, NOW - HOUR); cs(s); });       // a later record closes it again
  R = analyze('-cs-run');
  assert.equal(R.reconcile?.sessions, 5);
  const F = loadFile(path.join(projects, '-cs-run', 'running.jsonl'), 7);
  assert.equal(F.costStates[0].running, true);
  assert.equal(loadFile(path.join(projects, '-cs-run', 's0.jsonl'), 8).costStates[0].running, undefined);
  // running or not, the unknown-cost warning and prices still read it
  session(projects, '-cs-run-u', 'u').reply(NOW - 2 * HOUR, {}).costState({ models: { [M]: { in: 1, out: 1, cost: 0 } }, unknown: true }).reply(NOW - HOUR, {}).save();
  assert.equal(analyze('-cs-run-u').unknownCost.sessions, 1);
  assert.equal(analyze('-cs-run-u').reconcile, null);
});

test('the models list shows up to three, then how many more, in every language', () => {
  const more = (n: number) => `+${n}`;
  assert.equal(modelList([], more), '');
  assert.equal(modelList(['a'], more), 'a');
  assert.equal(modelList(['a', 'b', 'c'], more), 'a, b, c');
  assert.equal(modelList(['a', 'b', 'c', 'd'], more), 'a, b, c+1');
  assert.equal(modelList(['a', 'b', 'c', 'd', 'e', 'f'], more), 'a, b, c+3');
  const say = (t: typeof I.en, models: string[], issue: 'priceFallback' | 'unknownCost') => {
    const info = { version: '', models, fallbackShare: 0.5, fastShare: 0, tokenGap: 0, costGap: 0, worst: [], unknownCostModels: models, keys: [] };
    return I.formatMessages({ formatIssues: [issue], formatInfo: info }, t)[0];
  };
  const W1 = ['m1'], W2 = ['m1', 'm2'], W5 = ['m1', 'm2', 'm3', 'm4', 'm5'];
  const want: Record<string, { one: RegExp[]; many: RegExp[]; five: RegExp[] }> = {
    en: { one: [/m1 is not in/, /that model is/], many: [/m1, m2 are not in/, /those models is an/], five: [/m1, m2, m3 and 2 more are not in/] },
    es: { one: [/m1 no está en/, /ese modelo es/], many: [/m1, m2 no están en/, /esos modelos es/], five: [/m1, m2, m3 y 2 más no están/] },
    vi: { one: [/vì m1 không có/, /mô hình đó chỉ/], many: [/vì các mô hình m1, m2 không có/, /các mô hình đó chỉ/], five: [/m1, m2, m3 và 2 mô hình khác không có/] },
    ja: { one: [/m1 が Claude Code/, /そのモデルのコスト/], many: [/m1, m2 が Claude Code/, /それらのモデルのコスト/], five: [/m1, m2, m3 ほか2件 が/] },
    'zh-CN': { one: [/由于 m1 不在/, /该模型的费用/], many: [/由于 m1, m2 不在/, /这些模型的费用/], five: [/m1, m2, m3等另外2个 不在/] },
  };
  for (const [code, t] of Object.entries(I.LANGS)) {
    const w = want[code];
    assert.ok(w, `${code} is covered`);
    assert.match(say(t, W1, 'priceFallback'), w.one[0], code);
    assert.match(say(t, W2, 'priceFallback'), w.many[0], code);
    for (const re of w.five) assert.match(say(t, W5, 'priceFallback'), re, code);
    assert.match(say(t, W1, 'unknownCost'), w.one[1], code);
    assert.match(say(t, W2, 'unknownCost'), w.many[1], code);
    assert.match(say(t, W5, 'unknownCost'), /m1, m2, m3/, code);
    assert.doesNotMatch(say(t, W5, 'unknownCost'), /m4|m5/, code);
  }
});

test('the cost message says the tokens are close, not that they match, in every language', () => {
  const info = { version: '', models: [], fallbackShare: 0, fastShare: 0, tokenGap: 0.03, costGap: 0.4, worst: [], unknownCostModels: [], keys: [] };
  const old: Record<string, RegExp> = { en: /Token counts match/, es: /coinciden/, vi: /khớp/, ja: /一致していますが/, 'zh-CN': /一致，但/ };
  const now: Record<string, RegExp> = { en: /Token counts are close to Claude Code's own totals, but the cost differs by 40%/, es: /se parecen a los totales de Claude Code, pero el coste difiere un 40%/, vi: /gần với tổng của Claude Code, nhưng chi phí lệch 40%/, ja: /に近いものの、?コストが 40% 異なります/, 'zh-CN': /接近，但费用相差 40%/ };
  for (const [code, t] of Object.entries(I.LANGS)) {
    const msg = I.formatMessages({ formatIssues: ['reconcileCost'], formatInfo: info }, t)[0];
    assert.doesNotMatch(msg, old[code], code);
    assert.match(msg, now[code], code);
  }
});
