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
  assert.deepEqual(loadFile(f, 2).costStates[0].models.m, { in: 1, out: 0, cr: 0, cw5: 70, cw1h: 0, cost: 1 });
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
