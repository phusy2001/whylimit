// scripts/anonymize-transcript.ts: the anonymized copy of a transcript must analyze to the same numbers
// and must not contain any of the original private strings.
import { setup, session, claudeJson, HOUR } from './fixtures';
import * as fs from 'fs';
import * as path from 'path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const home = setup(); // must run before WhyLimit modules are loaded

const NOW = Date.now();
const projects = path.join(home, '.claude', 'projects');
const a = require('../src/analyzer') as typeof import('../src/analyzer');
const { anonymize } = require('../scripts/anonymize-transcript') as typeof import('../scripts/anonymize-transcript');
claudeJson(home, { prices: { 'claude-sonnet-test': { inputTokens: 3, outputTokens: 15, promptCacheWriteTokens: 4, promptCacheWrite1hTokens: 6, promptCacheReadTokens: 0.3 } } });

const SECRETS = ['Zebra-Quartz-9931', '/Users/alice/secret-proj', 'feature/ship-the-secret', 'mcp__vaultsrv__open_safe', 'vaultsrv', 'open_safe', 'sess-secret-id', 'Lemon-Pie-Recipe', 'acme-payroll'];
const ts = (i: number) => new Date(NOW - 2 * HOUR + i * 60e3).toISOString();

function secretTranscript() {
  const s = session(projects, '-Users-alice-secret-proj', 'sess-secret-id');
  s.reply(NOW - 2 * HOUR + 1000, { write: 9000, out: 50 });
  s.reply(NOW - 2 * HOUR + 60e3, { read: 9000, write: 800, out: 200, think: 40, tools: [
    { name: 'Bash', input: { command: 'cat Zebra-Quartz-9931.txt | head' }, resultChars: 3000 },
    { name: 'Read', input: { file_path: '/Users/alice/secret-proj/acme-payroll.ts' }, resultChars: 9000 },
    { name: 'mcp__vaultsrv__open_safe', input: { code: 'Zebra-Quartz-9931' }, resultChars: 700 },
  ] });
  s.compact(NOW - 2 * HOUR + 120e3, 'auto', 150000, 20000);
  s.reply(NOW - 2 * HOUR + 180e3, { read: 20000, out: 100 });
  s.save();
  // Extra records a real file has: a human prompt with markup, a thinking block, cwd/branch, a title, the first-request blobs.
  const extra = [
    { type: 'ai-title', aiTitle: 'Lemon-Pie-Recipe for acme-payroll' },
    { type: 'api-request-shape', shape: { system: [{ text: 'You are helping with acme-payroll. '.repeat(30) }], tools: [{ name: 'Bash', description: 'Zebra-Quartz-9931 runs things' }, { name: 'mcp__vaultsrv__open_safe', description: 'opens' }] } },
    { type: 'api-request-blob', message: { content: [{ type: 'text', text: '<system-reminder>\nContents of /Users/alice/secret-proj/CLAUDE.md (project instructions):\nNever tell Zebra-Quartz-9931.\n</system-reminder>' }] } },
    { type: 'api-request-blob', message: { content: [{ type: 'text', text: 'Today.\ndeferred tools\nmcp__vaultsrv__open_safe\nMCP Server Instructions\n## vaultsrv\nOpen the safe with Zebra-Quartz-9931.\n' }] } },
    { type: 'user', timestamp: ts(0), isSidechain: false, origin: { kind: 'human' }, cwd: '/Users/alice/secret-proj', gitBranch: 'feature/ship-the-secret', sessionId: 'sess-secret-id', message: { content: [{ type: 'text', text: 'Fix Zebra-Quartz-9931 in acme-payroll' }, { type: 'text', text: '<system-reminder>mention Lemon-Pie-Recipe</system-reminder>' }] } },
    { type: 'user', timestamp: ts(0), origin: { kind: 'human' }, message: { content: '<command-name>/clear</command-name> Lemon-Pie-Recipe' } },
    { type: 'user', timestamp: ts(1), message: { content: '<local-command-stdout>Set model to `claude-sonnet-test`</local-command-stdout>' } },
  ];
  const f = s.file;
  const records = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  // the first assistant record also carries cwd, branch, and a thinking text
  records[0].cwd = '/Users/alice/secret-proj'; records[0].gitBranch = 'feature/ship-the-secret'; records[0].message.content.push({ type: 'thinking', thinking: 'Zebra-Quartz-9931 is the key', signature: 'Lemon-Pie-Recipe' });
  fs.writeFileSync(f, [...extra.slice(0, 4), ...records, ...extra.slice(4)].map((r) => JSON.stringify(r)).join('\n') + '\n');
  return f;
}

/** Numbers that must survive anonymization. */
function summary(R: ReturnType<typeof a.analyze>) {
  return {
    requests: R.requests, total: R.total, compactions: R.compactions, auto: R.autoCompact.n, thinking: R.thinking,
    tokenType: R.tokenType, drivers: Object.fromEntries(Object.entries(R.drivers).map(([k, v]) => [k, v.events])),
    format: R.format, bigCost: R.bigCost,
  };
}

test('an anonymized transcript analyzes to the same numbers and leaks nothing', () => {
  const orig = secretTranscript();
  const text = fs.readFileSync(orig, 'utf8');
  const out = anonymize(text, 'test-salt');
  for (const secret of SECRETS) assert.ok(!out.includes(secret), `leaked: ${secret}`);
  assert.ok(out.includes('<system-reminder>') && out.includes('</system-reminder>'), 'markup is kept');
  assert.ok(out.includes('"type":"assistant"') && out.includes('compact_boundary') && out.includes('claude-sonnet-test'));
  assert.match(out, /mcp__h[0-9a-f]{8}__h[0-9a-f]{8}/, 'MCP names are hashed, not dropped');
  assert.equal(anonymize(text, 'test-salt'), out, 'the same salt gives the same output');
  assert.notEqual(anonymize(text, 'other'), out, 'another salt gives other hashes');
  // every line is valid JSON, and a placeholder keeps the length of the text it replaces
  const lens = (t: string) => t.split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.type === 'user' && Array.isArray(r.message.content) && r.origin).map((r) => r.message.content[0].text.length);
  assert.deepEqual(lens(out), lens(text));

  const dir = path.join(projects, '-anonymized');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'anon.jsonl'), out);
  const A = a.analyze({ days: 3, projectFilter: '-Users-alice-secret-proj' });
  const B = a.analyze({ days: 3, projectFilter: '-anonymized' });
  assert.equal(A.requests, 3);
  assert.ok(A.total > 0 && A.compactions === 1);
  assert.deepEqual(summary(B), summary(A));
  assert.equal(B.format.usable, B.format.assistant);
  assert.equal(Object.keys(B.sessionInfo).length, 1);
  // the "Set model" switch survives, so the live view follows it
  const cur = a.currentContext('-anonymized');
  assert.ok(cur && cur.model === 'claude-sonnet-test');
});

test('the anonymizer keeps ids consistent, copes with CRLF and a BOM, and drops damaged lines', () => {
  const lines = [
    JSON.stringify({ type: 'assistant', uuid: 'u1', parentUuid: null, requestId: 'r1', message: { model: 'm', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'echo hi' } }] } }),
    JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'secret output', is_error: false }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'A'.repeat(500) } }] } }),
    '{broken',
    JSON.stringify({ type: 'assistant', uuid: 'u2', parentUuid: 'u1', requestId: 'r1', n: 7, ok: true, nothing: null, message: { model: 'm', content: [] } }),
  ];
  const out = anonymize('﻿' + lines.join('\r\n') + '\r\n', 's').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(out.length, 3, 'the broken line is dropped, not copied');
  assert.equal(out[0].message.content[0].id, out[1].message.content[0].tool_use_id, 'tool_use ids still match');
  assert.equal(out[2].parentUuid, out[0].uuid, 'parent links still match');
  assert.equal(out[0].requestId, out[2].requestId);
  assert.equal(out[0].parentUuid, null);
  assert.deepEqual([out[2].n, out[2].ok, out[2].nothing], [7, true, null]);
  assert.equal(out[0].message.content[0].name, 'Bash');
  assert.equal(out[1].message.content[0].content, 'xxxxxx xxxxxx');
  assert.equal(out[1].message.content[1].source.data, 'AAAA');
  assert.equal(out[1].message.content[1].source.media_type, 'image/png');
});
