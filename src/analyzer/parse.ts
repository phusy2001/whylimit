// Reads a transcript (.jsonl) once, in chunks, and keeps the result per file until it changes.

import * as fs from 'fs';
import { StringDecoder } from 'string_decoder';
import { DAY } from '../constants';
import { IMAGE_CHARS } from './util';
import { toolDetail } from './tools';
import { splitBaseline } from './baseline';
import { toCostState, keepLast } from './coststate';
import type { Compact, CostState, Prompt, Req, TranscriptFile, Usage } from '../types';

/** A reply while its transcript is being read: `usage` is still missing until a record carries it. */
type PendingReq = Omit<Req, 'usage'> & { usage: Usage | null };
// The keys of message.usage WhyLimit knows (Claude Code 2.1.x). A new one may mean a new kind of tokens or pricing; they are counted, not guessed at.
const KNOWN_USAGE_KEYS = new Set(['cache_creation', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'fallback_credit', 'inference_geo', 'input_tokens', 'iterations', 'output_tokens', 'output_tokens_details', 'server_tool_use', 'service_tier', 'speed']);
const newerVersion = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true }) > 0;
const MAX_DAYS = 60;  // never load older than this
const cache: Map<string, TranscriptFile> = new Map();
function resultChars(content: any) {
  if (typeof content === 'string') return content.length;
  let n = 0;
  for (const b of Array.isArray(content) ? content : []) n += b && b.type === 'image' ? IMAGE_CHARS : (b && b.text ? b.text.length : 0);
  return n;
}
function promptText(content: any) {
  if (typeof content === 'string') return content.startsWith('<') ? '' : content;
  return (Array.isArray(content) ? content : []).filter((b) => b && b.type === 'text' && b.text && !b.text.startsWith('<')).map((b) => b.text).join('\n');
}

/**
 * Calls fn(line) for every line of a file, reading it in 1 MB chunks instead of all at once,
 * so memory stays low on large transcripts (a single file can be 70 MB+). Throws if the file can't be opened.
 */
const CHUNK = 1 << 20;
function forEachLine(file: string, fn: (line: string) => void) {
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.allocUnsafe(CHUNK);
  const dec = new StringDecoder('utf8'); // keeps multi-byte characters split across chunks intact
  let rest = '', first = true;
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, CHUNK, null);
      if (!n) break;
      let text = rest + dec.write(buf.subarray(0, n));
      // A byte-order mark (some Windows editors and tools write one) would make the first record unparsable.
      if (first) { first = false; if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); }
      let start = 0; let nl;
      while ((nl = text.indexOf('\n', start)) !== -1) { fn(text.slice(start, nl)); start = nl + 1; }
      rest = text.slice(start);
    }
    rest += dec.end();
    if (rest) fn(rest);
  } finally { fs.closeSync(fd); }
}

// How a record is recognised before it is parsed. Claude Code writes compact JSON (`"type":"assistant"`),
// which a plain substring test finds quickly; if a writer ever adds spaces after colons, the tolerant
// patterns take over, so a cosmetic change in the files does not silently empty the report.
const PATTERNS = {
  compact: /"subtype"\s*:\s*"compact_boundary"/,
  title: /^\{\s*"type"\s*:\s*"ai-title"/,
  costState: /^\{\s*"type"\s*:\s*"cost-state"/,
  shape: /^\{\s*"type"\s*:\s*"api-request-shape"/,
  blob: /^\{\s*"type"\s*:\s*"api-request-blob"/,
  assistant: /"type"\s*:\s*"assistant"/,
  toolResult: /"tool_result"/,
  human: /"kind"\s*:\s*"human"/,
  sidechain: /"isSidechain"\s*:\s*true/,
};
const EXACT: Record<keyof typeof PATTERNS, string> = {
  compact: '"subtype":"compact_boundary"', title: '{"type":"ai-title"', costState: '{"type":"cost-state"', shape: '{"type":"api-request-shape"', blob: '{"type":"api-request-blob"',
  assistant: '"type":"assistant"', toolResult: '"tool_result"', human: '"kind":"human"', sidechain: '"isSidechain":true',
};
const startsLike = new Set<keyof typeof PATTERNS>(['title', 'costState', 'shape', 'blob']);
/** Is this raw line a record of that kind? (Cheap test, before any JSON.parse.) */
function lineIs(line: string, k: keyof typeof PATTERNS, spaced = line.includes('": ')) {
  return spaced ? PATTERNS[k].test(line) : startsLike.has(k) ? line.startsWith(EXACT[k]) : line.includes(EXACT[k]);
}

function loadFile(file: string, mtimeMs: number): TranscriptFile {
  const hit = cache.get(file);
  if (hit && hit.mtimeMs === mtimeMs) return hit;
  const reqs: Map<string, PendingReq> = new Map();
  const results: Map<string, number> = new Map();
  let title = '', branch = '', cwd = '', firstAssistantSeen = false;
  let shape: { system?: { text?: string }[]; tools?: { name: string }[]; } | null = null;
  const blobs: string[] = [];
  const prompts: Prompt[] = [];
  const compacts: Compact[] = [];
  // format check: assistant records vs. records with the usage fields WhyLimit needs, the newest Claude Code version
  // seen, usage keys WhyLimit does not know (key -> records) and records not in standard speed
  const fmt = { assistant: 0, usable: 0, version: '', keys: {} as Record<string, number>, fast: 0 };
  const states: Map<string, CostState> = new Map();
  let dropped = 0;
  const replied = new Set<string>(); // sessions with a main-thread reply after their latest cost-state: still running
  const minT = Date.now() - MAX_DAYS * DAY;
  const onLine = (line: string) => {
    if (!line) return;
    const spaced = line.includes('": '); // pretty-printed JSON: use the tolerant patterns
    const is = (k: keyof typeof PATTERNS) => lineIs(line, k, spaced);
    // Real compaction marker (manual /compact or automatic when the context gets too long).
    if (is('compact')) {
      try {
        const d = JSON.parse(line); const m = d.compactMetadata || {};
        if (!d.isSidechain && d.timestamp) compacts.push({ t: Date.parse(d.timestamp), trigger: m.trigger === 'manual' ? 'manual' : 'auto', pre: m.preTokens || 0 });
      } catch { /* ignore */ }
      return;
    }
    if (is('costState')) { try { const st = toCostState(JSON.parse(line)); if (st) { keepLast(states, st); replied.delete(st.session); } } catch { /* ignore */ } return; }
    if (is('title')) { try { title = JSON.parse(line).aiTitle || title; } catch { /* ignore */ } return; }
    if (!firstAssistantSeen) {
      if (!shape && is('shape')) { try { shape = JSON.parse(line).shape; } catch { /* ignore */ } return; }
      if (is('blob')) {
        try { const c = JSON.parse(line).message.content; for (const b of Array.isArray(c) ? c : []) if (b && b.text) blobs.push(b.text); } catch { /* ignore */ }
        return;
      }
    }
    if (is('assistant')) {
      let d; try { d = JSON.parse(line); } catch { return; }
      if (d.type === 'assistant') fmt.assistant++;
      if (d.type === 'assistant' && !d.isSidechain && typeof d.sessionId === 'string') replied.add(d.sessionId);
      if (d.type !== 'assistant' || !d.timestamp || !d.message) return;
      const mu = d.message.usage;
      if (mu && typeof mu.output_tokens === 'number') fmt.usable++;
      if (typeof d.version === 'string' && newerVersion(d.version, fmt.version)) fmt.version = d.version;
      if (mu && typeof mu === 'object') {
        for (const k of Object.keys(mu)) if (!KNOWN_USAGE_KEYS.has(k)) fmt.keys[k] = (fmt.keys[k] || 0) + 1;
        if (typeof mu.speed === 'string' && mu.speed !== 'standard') fmt.fast++;
      }
      firstAssistantSeen = true;
      if (d.gitBranch) branch = d.gitBranch; if (d.cwd) cwd = d.cwd;
      const t = Date.parse(d.timestamp);
      if (!(t >= minT)) { dropped++; return; } // also skips an unreadable timestamp (NaN)
      const id = d.requestId || d.uuid;
      let r = reqs.get(id);
      if (!r) {
        r = { t, usage: null, model: d.message.model || d.requestedModel, side: !!d.isSidechain,
          skill: d.attributionSkill, mcp: d.attributionMcpServer, calls: [], session: d.sessionId };
        reqs.set(id, r);
      }
      const u = d.message.usage;
      if (u && (!r.usage || (u.output_tokens || 0) >= (r.usage.output_tokens || 0))) r.usage = u;
      for (const b of Array.isArray(d.message.content) ? d.message.content : []) {
        if (b && b.type === 'tool_use') r.calls.push({ id: b.id, name: b.name, ...toolDetail(b.name, b.input) });
      }
      return;
    }
    if (is('toolResult')) {
      let d; try { d = JSON.parse(line); } catch { return; }
      for (const b of Array.isArray(d.message && d.message.content) ? d.message.content : []) {
        if (b && b.type === 'tool_result') results.set(b.tool_use_id, resultChars(b.content));
      }
      return;
    }
    if (is('human')) {
      let d; try { d = JSON.parse(line); } catch { return; }
      if (d.type === 'user' && !d.isSidechain && d.origin && d.origin.kind === 'human') {
        const p = promptText(d.message && d.message.content).trim();
        if (p) prompts.push({ t: Date.parse(d.timestamp) || 0, text: p.slice(0, 400) });
      }
    }
  };
  try { forEachLine(file, onLine); } catch { return { mtimeMs, reqs: [], results, title, prompts, branch, cwd, baseline: null, compacts, fmt: { assistant: 0, usable: 0, version: '', keys: {}, fast: 0 }, dropped: 0, costStates: [] }; }
  for (const st of states.values()) if (replied.has(st.session)) st.running = true;
  const val = {
    mtimeMs, title, branch, cwd, prompts: prompts.slice(-8), results, compacts, fmt, dropped, costStates: [...states.values()],
    reqs: [...reqs.values()].filter((r): r is Req => !!r.usage).sort((a, b) => a.t - b.t),
    baseline: shape ? splitBaseline(shape, blobs) : null,
  };
  cache.set(file, val);
  return val;
}

export { forEachLine, loadFile, lineIs, MAX_DAYS };
