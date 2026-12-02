// The live view: size of the current conversation(s) from the file tail, and hand-off facts.

import * as fs from 'fs';
import * as path from 'path';
import { ctxOf } from './util';
import { projectFiles } from './roots';
import { loadFile, lineIs } from './parse';
import type { SessionTail } from '../types';
/** The most recently written main-session transcript. */
function latestFile(projectFilter: string = ''): { f: string; mtimeMs: number; size: number } | null {
  let best: { f: string; mtimeMs: number; size: number } | null = null;
  for (const f of projectFiles(projectFilter, { localOnly: true })) {
    if (f.includes(`${path.sep}subagents${path.sep}`)) continue;
    let st; try { st = fs.statSync(f); } catch { continue; }
    if (!best || st.mtimeMs > best.mtimeMs) best = { f, mtimeMs: st.mtimeMs, size: st.size };
  }
  return best;
}

/** Model of the last main-session reply before line i (used after a compaction, which has no usage). */
function lastModel(lines: string[], i: number) {
  for (let j = i - 1; j >= 0; j--) {
    const l = lines[j];
    if (!lineIs(l, 'assistant') || lineIs(l, 'sidechain')) continue;
    try { const d = JSON.parse(l); if (d.message && d.message.model) return d.message.model; } catch { /* partial */ }
  }
  return null;
}

/**
 * `/model` prints "Set model to `<id>`" as local command output right away, before Claude's next
 * reply. Only that output counts: the same words inside a message or tool input are ignored.
 */
const MODEL_SWITCH = /local-command-stdout>Set model to[^`<]*`([A-Za-z0-9._\-[\]]+)`/;

/**
 * Cheap: context size of one main session, from the file tail.
 * { ctx, ageMs, model, compacted?, title, sid, file }. The model follows a `/model` switch immediately.
 */
function sessionTail(file: string, mtimeMs: number, size: number): SessionTail | null {
  const len = Math.min(size, 600 * 1024);
  const buf = Buffer.alloc(len);
  const fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, buf, 0, len, size - len); } finally { fs.closeSync(fd); }
  const lines = buf.toString('utf8').replace(/^\uFEFF/, '').split('\n'); // a byte-order mark only when the tail is the whole file
  let switched = null; let title = '';
  for (const l of lines) if (lineIs(l, 'title')) { try { title = JSON.parse(l).aiTitle || title; } catch { /* partial */ } }
  const base = { ageMs: Date.now() - mtimeMs, title, sid: path.basename(file, '.jsonl'), file };
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (!switched && l.includes('local-command-stdout>Set model to')) { const m = MODEL_SWITCH.exec(l); if (m) switched = m[1]; }
    // /compact writes a boundary record but no assistant usage until the next reply,
    // so a boundary newer than the last usage means the context is now the post-compact size.
    if (lineIs(l, 'compact') && !lineIs(l, 'sidechain')) {
      try {
        const m = JSON.parse(l).compactMetadata || {};
        if (m.postTokens > 0) return { ...base, ctx: m.postTokens, compacted: true, model: switched || lastModel(lines, i) };
      } catch { /* partial first line */ }
      continue;
    }
    if (!lineIs(l, 'assistant') || lineIs(l, 'sidechain')) continue;
    try {
      const d = JSON.parse(l); const u = d.message && d.message.usage;
      if (u && ctxOf(u) > 0) return { ...base, ctx: ctxOf(u), model: switched || d.message.model };
    } catch { /* partial first line */ }
  }
  return null;
}

/** The most recently active main session (kept for callers that need one). */
function currentContext(projectFilter = '') {
  const best = latestFile(projectFilter);
  return best ? sessionTail(best.f, best.mtimeMs, best.size) : null;
}

/** Every main session written in the last `activeMs` (parallel sessions), newest first. */
function currentContexts(projectFilter = '', activeMs = 10 * 60e3) {
  const now = Date.now(); const out = [];
  for (const f of projectFiles(projectFilter, { localOnly: true })) {
    if (f.includes(`${path.sep}subagents${path.sep}`)) continue;
    let st; try { st = fs.statSync(f); } catch { continue; }
    if (now - st.mtimeMs > activeMs) continue;
    try { const s = sessionTail(f, st.mtimeMs, st.size); if (s) out.push(s); } catch { /* unreadable */ }
  }
  return out.sort((a, b) => a.ageMs - b.ageMs);
}

/** Facts for a hand-off prompt from the most recent session. */
function handoffFacts(projectFilter = '') {
  const best = latestFile(projectFilter);
  if (!best) return null;
  const F = loadFile(best.f, best.mtimeMs);
  const edited = [];
  for (const r of F.reqs) for (const c of r.calls) {
    if (['Edit', 'Write', 'NotebookEdit'].includes(c.name) && c.key) {
      const rel = F.cwd && (c.key.startsWith(F.cwd + '/') || c.key.startsWith(F.cwd + '\\')) ? c.key.slice(F.cwd.length + 1) : c.key; // Windows paths use a backslash
      const i = edited.indexOf(rel); if (i >= 0) edited.splice(i, 1); edited.push(rel);
    }
  }
  const last = F.reqs.filter((r) => !r.side).pop();
  return { title: F.title, branch: F.branch, prompts: F.prompts.slice(-4).map((p) => p.text), edited: edited.slice(-15), ctx: last ? ctxOf(last.usage) : 0 };
}

export { currentContext, currentContexts, handoffFacts };
