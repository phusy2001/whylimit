// Claude Code's transcript and state files are not a public API. These tests feed WhyLimit the shapes
// it may meet when they change a little (spacing, missing fields, damage) and check it keeps working,
// or says clearly that it cannot, instead of showing wrong numbers silently.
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
claudeJson(home, { prices: { 'claude-sonnet-test': { inputTokens: 3, outputTokens: 15, promptCacheWriteTokens: 4, promptCacheWrite1hTokens: 6, promptCacheReadTokens: 0.3 } } });

const analyze = (project: string) => a.analyze({ days: 3, projectFilter: project });
const lines = (file: string) => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
/** The same records as one-line JSON with spaces after colons and commas, as a pretty-printing writer would produce. */
const spaced = (l: string) => JSON.stringify(JSON.parse(l), null, 1).replace(/\s*\n\s*/g, ' ');

function standard(project: string, sid: string) {
  const s = session(projects, project, sid);
  for (let i = 0; i < 6; i++) s.reply(NOW - 2 * HOUR + i * 60e3, { read: 20000 + i * 5000, write: 3000, out: 200, tools: [{ name: 'Bash', input: { command: 'ls' }, resultChars: 4000 }] });
  s.compact(NOW - 2 * HOUR + 400e3, 'auto', 150000, 20000);
  s.save();
  return s.file;
}

test('pretty-printed JSON gives the same numbers as compact JSON', () => {
  const f = standard('-fmt-compact', 's1');
  const f2 = path.join(projects, '-fmt-spaced', 's1.jsonl');
  fs.mkdirSync(path.dirname(f2), { recursive: true });
  fs.writeFileSync(f2, lines(f).map(spaced).join('\n') + '\n');
  assert.ok(lines(f2)[0].includes('"type": '), 'the copy really has spaces');
  const A = analyze('-fmt-compact'), B = analyze('-fmt-spaced');
  assert.ok(A.total > 0 && A.requests === 6);
  assert.equal(B.requests, A.requests);
  assert.ok(Math.abs(B.total - A.total) < 1e-12);
  assert.equal(B.compactions, A.compactions, 'compaction markers are found too');
  assert.equal(B.format.usable, B.format.assistant, 'the format check sees usable records');
});

test('the status-bar tail reader also copes with spaces', () => {
  const f = standard('-fmt-tail-a', 's2');
  const f2 = path.join(projects, '-fmt-tail-b', 's2.jsonl');
  fs.mkdirSync(path.dirname(f2), { recursive: true });
  fs.writeFileSync(f2, lines(f).map(spaced).join('\n') + '\n');
  const x = a.currentContext('-fmt-tail-a'), y = a.currentContext('-fmt-tail-b');
  assert.ok(x && y && x.ctx > 0);
  assert.equal(y.ctx, x.ctx);
});

test('damage is skipped: garbage lines, a cut-off last line, unknown record types, a record without a timestamp', () => {
  const f = standard('-fmt-damaged', 's3');
  const ok = lines(f);
  const extra = [
    '{not json at all', '', '   ', '{"type":"assistant","timestamp":"not a date","message":{"usage":{"output_tokens":5}}}',
    '{"type":"some-future-record","payload":{"a":1}}', '{"type":"assistant","message":{"usage":{"output_tokens":5}}}',
    ok[0].slice(0, ok[0].length / 2), // a write cut short
  ];
  fs.writeFileSync(f, [...ok, ...extra].join('\n'));
  const R = analyze('-fmt-damaged');
  assert.equal(R.requests, 6, 'only the six real replies count');
  assert.ok(Number.isFinite(R.total) && R.total > 0);
});

test('usage with fewer fields still counts: no cache breakdown, no thinking, missing input_tokens', () => {
  const dir = path.join(projects, '-fmt-old');
  fs.mkdirSync(dir, { recursive: true });
  const rec = (i: number, usage: object) => JSON.stringify({ type: 'assistant', timestamp: new Date(NOW - HOUR + i * 60e3).toISOString(), sessionId: 'old', requestId: `r${i}`, message: { model: 'claude-sonnet-test', content: [], usage } });
  fs.writeFileSync(path.join(dir, 'old.jsonl'), [
    rec(0, { input_tokens: 10, output_tokens: 100, cache_creation_input_tokens: 5000, cache_read_input_tokens: 0 }), // no 5m/1h split
    rec(1, { output_tokens: 100, cache_read_input_tokens: 5000 }), // no input_tokens, no creation
    rec(2, { input_tokens: 10, output_tokens: 100 }), // nothing cached
  ].join('\n') + '\n');
  const R = analyze('-fmt-old');
  assert.equal(R.requests, 3);
  assert.ok(R.total > 0 && Number.isFinite(R.total));
  assert.ok(Object.values(R.tokenType).every(Number.isFinite), 'no NaN in the split by token type');
});

test('an unknown model is priced with the fallback table, not skipped', () => {
  const dir = path.join(projects, '-fmt-newmodel');
  fs.mkdirSync(dir, { recursive: true });
  const rec = JSON.stringify({ type: 'assistant', timestamp: new Date(NOW - HOUR).toISOString(), sessionId: 'n', requestId: 'n1', message: { model: 'claude-future-9', content: [], usage: { input_tokens: 100, output_tokens: 100 } } });
  fs.writeFileSync(path.join(dir, 'n.jsonl'), rec + '\n');
  const R = analyze('-fmt-newmodel');
  assert.equal(R.requests, 1);
  assert.ok(R.total > 0);
  assert.deepEqual(R.priceFallback.models, ['claude-future-9']);
  assert.equal(R.priceFallback.share, 1, 'all of this cost is priced with the fallback');
});

test('records without usage are noticed: the format check warns instead of showing an empty page', () => {
  const dir = path.join(projects, '-fmt-nousage');
  fs.mkdirSync(dir, { recursive: true });
  const rec = (i: number) => JSON.stringify({ type: 'assistant', timestamp: new Date(NOW - HOUR + i * 1000).toISOString(), sessionId: 'u', requestId: `u${i}`, message: { model: 'claude-sonnet-test', content: [] } });
  fs.writeFileSync(path.join(dir, 'u.jsonl'), Array.from({ length: 30 }, (_, i) => rec(i)).join('\n') + '\n');
  const R = analyze('-fmt-nousage');
  assert.equal(R.format.assistant, 30);
  assert.equal(R.format.usable, 0);
  assert.ok(engine.formatIssues(R).includes('transcripts'));
});

test('~/.claude.json: missing, broken or reshaped never throws; a reshaped one is reported', () => {
  const file = path.join(home, '.claude.json');
  const cs = require('../src/claude-state') as typeof import('../src/claude-state');
  const original = fs.readFileSync(file, 'utf8');
  try {
    for (const body of ['', '{broken', 'null', '[]', '{"projects":"x","cachedUsageUtilization":5,"additionalModelCostsCache":[1]}']) {
      fs.writeFileSync(file, body);
      assert.doesNotThrow(() => cs.readClaudeState(), `body: ${body}`);
      assert.doesNotThrow(() => a.priceOf('claude-sonnet-test'));
    }
    fs.writeFileSync(file, '{"somethingNew":1}');
    assert.ok(engine.formatIssues({ format: { assistant: 0, usable: 0 } }).includes('claudeJson'), 'none of the known fields is present');
    fs.unlinkSync(file);
    assert.doesNotThrow(() => cs.readClaudeState());
    assert.deepEqual(engine.formatIssues({ format: { assistant: 0, usable: 0 } }), [], 'no file at all is not a format change');
  } finally { fs.writeFileSync(file, original); }
});
