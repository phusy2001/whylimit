// What changes between operating systems: line endings and a byte-order mark written by Windows tools,
// project folder names that encode a Windows path, a home folder with spaces and non-ASCII letters, and
// timestamps with a coarse resolution. All of it runs on every OS in CI.
import { session, claudeJson, HOUR } from './fixtures';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { test } from 'node:test';
import assert from 'node:assert/strict';

// A home folder whose name has spaces and non-ASCII letters (set before WhyLimit is loaded: paths resolve from it).
const home = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'whylimit-plat-')), 'Zoë Müller – my home');
process.env.HOME = home;
process.env.USERPROFILE = home;
fs.mkdirSync(path.join(home, '.claude', 'projects'), { recursive: true });

const NOW = Date.now();
const projects = path.join(home, '.claude', 'projects');
const a = require('../src/analyzer') as typeof import('../src/analyzer');
const engine = require('../src/engine') as typeof import('../src/engine');
const cs = require('../src/claude-state') as typeof import('../src/claude-state');
const paths = require('../src/paths') as typeof import('../src/paths');
const PRICE = { inputTokens: 3, outputTokens: 15, promptCacheWriteTokens: 4, promptCacheWrite1hTokens: 6, promptCacheReadTokens: 0.3 };
claudeJson(home, { prices: { 'claude-sonnet-test': PRICE } });

/** Writes the standard session; returns its file and its raw text. */
function standard(project: string, sid = 's1') {
  const s = session(projects, project, sid);
  s.reply(NOW - 2 * HOUR, { write: 20000, out: 100 });
  for (let i = 1; i < 6; i++) s.reply(NOW - 2 * HOUR + i * 60e3, { read: 20000 + i * 5000, write: 3000, out: 200, tools: [{ name: 'Bash', input: { command: 'ls' }, resultChars: 4000 }] });
  s.compact(NOW - 2 * HOUR + 400e3, 'auto', 150000, 20000);
  s.reply(NOW - 2 * HOUR + 500e3, { read: 20000, out: 100 });
  s.save();
  return { file: s.file, text: fs.readFileSync(s.file, 'utf8') };
}
const write = (project: string, name: string, data: string | Buffer) => {
  const dir = path.join(projects, project); fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, name); fs.writeFileSync(f, data); return f;
};
const sum = (project: string) => { const R = a.analyze({ days: 3, projectFilter: project }); return { requests: R.requests, total: R.total, compactions: R.compactions, drivers: Object.keys(R.drivers).sort(), usable: R.format.usable, assistant: R.format.assistant }; };

test('the fake home really has spaces and non-ASCII letters, and WhyLimit resolves it', () => {
  assert.equal(paths.HOME, home);
  assert.equal(paths.PROJECTS_DIR, projects);
  assert.match(paths.CLAUDE_JSON, /Zoë Müller – my home/);
  assert.ok(fs.existsSync(paths.CLAUDE_JSON));
});

const base = standard('-plat-lf').text;
const expected = sum('-plat-lf');

test('LF transcript baseline in that home', () => {
  assert.equal(expected.requests, 7);
  assert.equal(expected.compactions, 1);
  assert.ok(expected.total > 0);
  assert.equal(expected.usable, expected.assistant);
});

test('CRLF line endings (Windows writers) give the same numbers as LF', () => {
  write('-plat-crlf', 's1.jsonl', base.replace(/\n/g, '\r\n'));
  assert.deepEqual(sum('-plat-crlf'), expected);
  const tail = a.currentContext('-plat-crlf'), ref = a.currentContext('-plat-lf');
  assert.ok(tail && ref);
  assert.equal(tail.ctx, ref.ctx);
});

test('CRLF: titles, compaction markers and the /model switch in the live view still parse', () => {
  const lines = [
    JSON.stringify({ type: 'ai-title', aiTitle: 'Windows title' }),
    ...base.split('\n').filter(Boolean),
    JSON.stringify({ type: 'user', timestamp: new Date(NOW - 60e3).toISOString(), message: { content: '<local-command-stdout>Set model to `claude-switched-test`</local-command-stdout>' } }),
  ];
  write('-plat-crlf2', 's1.jsonl', lines.join('\r\n') + '\r\n');
  const cur = a.currentContext('-plat-crlf2');
  assert.ok(cur);
  assert.equal(cur.title, 'Windows title');
  assert.equal(cur.model, 'claude-switched-test');
  assert.equal(a.analyze({ days: 3, projectFilter: '-plat-crlf2' }).compactions, 1);
});

test('a final line without a newline, CRLF or not, is not lost', () => {
  write('-plat-nonl', 's1.jsonl', base.replace(/\n/g, '\r\n').trimEnd());
  assert.deepEqual(sum('-plat-nonl'), expected);
});

test('a UTF-8 byte-order mark at the start of the file does not hide the first record', () => {
  write('-plat-bom', 's1.jsonl', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(base)]));
  assert.deepEqual(sum('-plat-bom'), expected, 'the first line is an assistant reply: it must still count');
});

test('a BOM before a first-line title or compaction marker is also tolerated', () => {
  const title = JSON.stringify({ type: 'ai-title', aiTitle: 'Bom title' });
  write('-plat-bom2', 's1.jsonl', '\uFEFF' + title + '\n' + base);
  const cur = a.currentContext('-plat-bom2');
  assert.ok(cur);
  assert.equal(cur.title, 'Bom title', 'the title record on the first line is read');
  assert.equal(a.analyze({ days: 3, projectFilter: '-plat-bom2' }).requests, expected.requests);
});

test('multi-byte characters survive reading (emoji, CJK, accents in prompts and tool output)', () => {
  const s = session(projects, '-plat-utf8', 'u1');
  s.reply(NOW - HOUR, { out: 50, read: 1000, tools: [{ name: 'Read', input: { file_path: '/home/dev/日本語/ファイル🙂.ts' }, resultChars: 30000 }] });
  s.reply(NOW - HOUR + 60e3, { out: 50, read: 12000 });
  s.mention(NOW - HOUR + 61e3, 'héllo wörld 🙂 日本語');
  s.save();
  // a big record so the 1 MB read chunks split a multi-byte character
  const big = JSON.stringify({ type: 'user', message: { content: 'é🙂日'.repeat(400000) } });
  fs.appendFileSync(s.file, big + '\n' + fs.readFileSync(s.file, 'utf8'));
  const R = a.analyze({ days: 3, projectFilter: '-plat-utf8' });
  assert.equal(R.requests, 2);
  assert.ok(R.reads && Object.keys(R.reads).some((k) => k.includes('日本語')));
});

test('project folders that start with "-" or encode a Windows path (C--Users-...) are found', () => {
  const win = 'C--Users-bob-My-Project'; // C:\Users\bob\My Project, how Claude Code names it on Windows
  const posix = '-home-bob-Other-Project';
  standard(win, 'w1'); standard(posix, 'p1'); standard('-D--code-app.v2-é', 'd1');
  assert.equal(a.analyze({ days: 3, projectFilter: win }).requests, 7);
  assert.equal(a.analyze({ days: 3, projectFilter: posix }).requests, 7);
  assert.ok(a.projectFiles('-D--code').length === 1);
  assert.deepEqual(Object.keys(a.analyze({ days: 3, projectFilter: win }).project), [win], 'cost is booked under the folder name');
  // the workspace filter turns a Windows folder path into the folder name Claude Code uses
  assert.equal(engine.projectFilter({ scope: 'workspace', workspace: 'C:\\Users\\bob\\My Project' }), win);
  assert.equal(engine.projectFilter({ scope: 'workspace', workspace: '/home/bob/Other Project' }), posix);
  const conf = { workspace: 'C:\\Users\\bob\\My Project', projectName: 'My Project', scope: 'workspace' as const, days: 3, extraDirs: [], warnK: 0, alertK: 0, routineSkills: [] };
  const res = engine.compute(conf, { applied: [], dismissed: [], calib: [] });
  assert.equal(res.fellBack, false, 'the Windows-style folder is matched, not replaced by "all projects"');
  assert.equal(res.R.requests, 7);
  assert.equal(res.R.requests, a.analyze({ days: 3, projectFilter: win }).requests);
});

test('handoff: Windows-style paths inside the working folder are shown relative to it', () => {
  const s = session(projects, 'C--Users-bob-Hand', 'h1');
  s.reply(NOW - HOUR, { out: 50, tools: [{ name: 'Edit', input: { file_path: 'C:\\Users\\bob\\Hand\\src\\a.ts' }, resultChars: 10 }] });
  s.save();
  const lines = fs.readFileSync(s.file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  lines[0].cwd = 'C:\\Users\\bob\\Hand';
  fs.writeFileSync(s.file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const h = a.handoffFacts('C--Users-bob-Hand');
  assert.ok(h);
  assert.deepEqual(h.edited, ['src\\a.ts']);
});

test('~/.claude.json rewritten with the same mtime but a different size is re-read', () => {
  const file = paths.CLAUDE_JSON;
  const body = (inTok: number) => JSON.stringify({ additionalModelCostsCache: { 'claude-x': { inputTokens: inTok, outputTokens: 10 } } });
  const when = new Date(Math.floor(Date.now() / 1000) * 1000 - 60e3);
  fs.writeFileSync(file, body(1)); fs.utimesSync(file, when, when);
  assert.equal(Math.round(cs.readClaudeState().prices['claude-x'].in * 1e6), 1);
  const stamp1 = cs.readClaudeState().stamp;
  fs.writeFileSync(file, body(12345)); fs.utimesSync(file, when, when); // longer, same timestamp
  assert.equal(fs.statSync(file).mtimeMs, stamp1, 'the timestamp really did not move');
  assert.equal(Math.round(cs.readClaudeState().prices['claude-x'].in * 1e6), 12345, 'a change of size is noticed');
  // unchanged file: the cached value is returned as it is
  const v = cs.readClaudeState();
  assert.equal(cs.readClaudeState(), v);
  claudeJson(home, { prices: { 'claude-sonnet-test': PRICE } });
});

test('a transcript whose mtime did not change is served from the cache; a new mtime re-reads it', () => {
  const f = write('-plat-cache', 's1.jsonl', base);
  const when = new Date(NOW - 3600e3); fs.utimesSync(f, when, when);
  assert.equal(sum('-plat-cache').requests, 7);
  fs.writeFileSync(f, base.split('\n').slice(0, 3).join('\n') + '\n'); fs.utimesSync(f, new Date(when.getTime() + 2000), new Date(when.getTime() + 2000));
  assert.equal(sum('-plat-cache').requests, 2, 'a changed file is read again');
});
