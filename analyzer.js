'use strict';
// Data layer: parses Claude Code transcripts and attributes usage.
// Cost unit: API-price equivalent in dollars, from Claude Code's own price table
// (claude-state.js). Without that table, fixed fallback prices keep the same scale.
const fs = require('fs');
const { StringDecoder } = require('string_decoder');
const path = require('path');
const os = require('os');
const { readClaudeState } = require('./claude-state');

// ---- prices ------------------------------------------------------------------
// Fallback $ per million tokens (Sonnet-like), times a per-family multiplier.
const FALLBACK = { in: 3, cw5: 3.75, cw1h: 6, cr: 0.3, out: 15 };
const FALLBACK_MULT = { haiku: 1 / 3, sonnet: 1, opus: 5 / 3, fable: 5 / 3 };
const FAMILIES = Object.keys(FALLBACK_MULT);
let priceStamp = null; const priceCache = new Map();
/** Per-token prices {in, cw5, cw1h, cr, out, source} for a model id. */
function priceOf(model) {
  const S = readClaudeState();
  if (S.stamp !== priceStamp) { priceStamp = S.stamp; priceCache.clear(); }
  const key = model || '';
  if (priceCache.has(key)) return priceCache.get(key);
  const m = key.toLowerCase();
  const ids = Object.keys(S.prices);
  // exact id → same id without/with a date suffix → newest entry of the same family
  let id = ids.find((k) => k === m) || ids.find((k) => m.startsWith(k + '-') || k.startsWith(m + '-'));
  const fam = FAMILIES.find((f) => m.includes(f));
  if (!id && fam) id = ids.filter((k) => k.includes(fam)).sort().pop();
  let p;
  if (id) p = { ...S.prices[id], source: 'table' };
  else {
    const k = (FALLBACK_MULT[fam] || 1) / 1e6;
    p = { in: FALLBACK.in * k, cw5: FALLBACK.cw5 * k, cw1h: FALLBACK.cw1h * k, cr: FALLBACK.cr * k, out: FALLBACK.out * k, source: 'fallback' };
  }
  priceCache.set(key, p);
  return p;
}
const DAY = 864e5;
const MAX_DAYS = 60;                 // never load older than this
// ---- conversation-length thresholds ------------------------------------------
// They flag COST (every turn re-reads the whole chat), so a bigger context window never raises them.
// Per model, in order: the user's setting (whylimit.contextWarnK / contextAlertK, 0 = auto)
// → lowered automatically when Claude auto-compacts early on that model (learned from history)
// → the 100k / 150k defaults. No model table to maintain.
const DEFAULT_LIM = { warn: 100e3, alert: 150e3 };
const manualLim = { warn: 0, alert: 0 };
let learnedFull = {}; // model -> { at (median), min, max, n } of Claude's auto-compaction points (tokens)
function setContextLimits(warnK, alertK) {
  manualLim.warn = Number(warnK) > 0 ? Number(warnK) * 1000 : 0;
  manualLim.alert = Number(alertK) > 0 ? Number(alertK) * 1000 : 0;
}
function setLearnedLimits(map) {
  learnedFull = {};
  for (const [m, v] of Object.entries(map || {})) learnedFull[m] = typeof v === 'number' ? { at: v, min: v, max: v, n: 1 } : v;
}
/**
 * Thresholds for one model: { warn, alert, source: 'manual' | 'learned' | 'default', fullK, minK, maxK }.
 * fullK = median auto-compaction point; minK–maxK = the range seen. All 0 when never auto-compacted.
 */
function limitsFor(model) {
  const L = learnedFull[model] || null;
  const full = L ? L.at : 0;
  const k = (v) => (v ? Math.round(v / 1000) : 0);
  const autoWarn = full ? Math.min(DEFAULT_LIM.warn, 0.5 * full) : DEFAULT_LIM.warn;
  const autoAlert = full ? Math.min(DEFAULT_LIM.alert, 0.75 * full) : DEFAULT_LIM.alert;
  const warn = manualLim.warn || autoWarn;
  const alert = Math.max(manualLim.alert || autoAlert, warn + 10e3); // alert stays above warn
  const source = manualLim.warn || manualLim.alert ? 'manual' : autoAlert < DEFAULT_LIM.alert ? 'learned' : 'default';
  return { warn, alert, source, fullK: k(full), minK: k(L && L.min), maxK: k(L && L.max) };
}
/**
 * Typical auto-compaction point per model, from the last `days` of history (all projects).
 * The model is the one that produced the last main-session reply before the compaction.
 */
function learnCompactPoints(days = 30) {
  const since = Date.now() - days * DAY;
  const pts = {};
  for (const f of projectFiles('')) {
    let st; try { st = fs.statSync(f); } catch { continue; }
    if (st.mtimeMs < since) continue;
    const F = loadFile(f, st.mtimeMs);
    if (!F.compacts.length) continue;
    const main = F.reqs.filter((r) => !r.side && r.model && !r.model.startsWith('<'));
    for (const c of F.compacts) {
      if (c.trigger !== 'auto' || !c.pre || c.t < since) continue;
      let model = null;
      for (const r of main) { if (r.t > c.t) break; model = r.model; }
      if (model) (pts[model] ||= []).push(c.pre);
    }
  }
  const out = {};
  for (const [m, v] of Object.entries(pts)) {
    v.sort((a, b) => a - b);
    out[m] = { at: v[Math.floor(v.length / 2)], min: v[0], max: v[v.length - 1], n: v.length };
  }
  return out;
}
const SOFT_CTX = DEFAULT_LIM.warn; // kept for export compatibility
const CHARS_PER_TOKEN = 3.5;         // rough, for tool output sizes
const IMAGE_CHARS = 5000;            // rough size of an image result
const ROUTINE_SKILLS = ['create-commit', 'create-pull-request', 'sync-docs', 'build-release', 'commit', 'commit-push-pr'];
// Fallback for work without a recognised skill: a short session that barely grows is "simple, repetitive" work.
const SIMPLE_MAX_TURNS = 8;          // main-session replies
const SIMPLE_MAX_GROWTH = 30000;     // tokens the conversation may grow beyond its first reply
/** True for a short, small, helper-free session (a quick question, a small fix). Skills decide when a skill is attributed. */
function isSimpleSession(F) {
  const main = [];
  for (const r of F.reqs) { if (r.side) return false; main.push(ctxOf(r.usage)); }
  return main.length > 0 && main.length <= SIMPLE_MAX_TURNS && !F.compacts.length && Math.max(...main) - main[0] <= SIMPLE_MAX_GROWTH;
}
/** Context-length bucket for re-read cost; 'long' is at or above the model's alert threshold. */
const bucketOf = (ctx, L) => (ctx >= L.alert ? 'long' : ctx >= L.warn ? 'high' : ctx >= L.warn / 2 ? 'mid' : 'short');

const family = (m) => { m = (m || '').toLowerCase(); return FAMILIES.find((k) => m.includes(k)) || m || 'unknown'; };
const add = (map, k, v) => { map[k] = (map[k] || 0) + v; };
const ctxOf = (u) => (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
const day = (t) => new Date(t).toLocaleDateString('sv');
/** Local 'YYYY-MM-DD HH' bucket for the 24-hour chart. */
const hourKey = (t) => { const d = new Date(t); return `${d.toLocaleDateString('sv')} ${String(d.getHours()).padStart(2, '0')}`; };
// ---- expensive vs. lighter models, judged by price (no model names to maintain) ------------------
const BIG_RATIO = 1.5;        // "expensive" = output price at least this many times the lighter reference model's
const SMALL_SHARE = 0.4;      // a model line priced below 40% of the median line is "small" (e.g. Haiku) and never the reference
/** "claude-sonnet-5-5" -> "Sonnet"; the label shown to the user, derived from the id. */
const modelLabel = (id) => { const w = String(id || '').replace(/^claude-/, '').match(/[a-z]+/i); return w ? w[0][0].toUpperCase() + w[0].slice(1).toLowerCase() : String(id || ''); };
const newer = (a, b) => a.localeCompare(b, undefined, { numeric: true });
let tierStamp = null; let tierVal = null;
/** { ref: {id, label, price} | null, isBig(model) } from the price table (the built-in family prices when there is none). */
function tiers() {
  const S = readClaudeState();
  if (tierVal && S.stamp === tierStamp) return tierVal;
  // One price per model line (Sonnet, Opus…): its newest version in the table.
  const lines = {};
  for (const id of Object.keys(S.prices).length ? Object.keys(S.prices) : FAMILIES) {
    const k = modelLabel(id);
    if (!lines[k] || newer(id, lines[k]) > 0) lines[k] = id;
  }
  const cand = Object.values(lines).map((id) => ({ id, price: priceOf(id) })).filter((x) => x.price.out > 0).sort((a, b) => a.price.out - b.price.out);
  const median = cand.length ? cand[Math.floor(cand.length / 2)].price.out : 0;
  const ref = cand.find((x) => x.price.out >= SMALL_SHARE * median) || null;
  tierStamp = S.stamp;
  tierVal = { ref: ref && { id: ref.id, label: modelLabel(ref.id), price: ref.price }, isBig: (model) => !!ref && priceOf(model).out >= BIG_RATIO * ref.price.out - 1e-12 };
  return tierVal;
}

function walk(dir, out) {
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.jsonl')) out.push(p);
  }
}

/** Stable driver ids; the UI layer translates them. */
function driverId(name) {
  if (!name) return 'text';
  if (name.startsWith('mcp__')) return 'mcp:' + name.split('__')[1];
  if (name === 'Agent' || name === 'Task') return 'agent';
  return 'tool:' + name;
}

/** "cd x && npx ng test --watch=false | tail" -> "npx ng test" */
function cmdKey(cmd) {
  const raw = String(cmd || '').replace(/["'`]/g, '');
  for (let seg of raw.split(/\s*(?:\n|\|\||&&|\||;)\s*/)) {
    seg = seg.trim();
    if (!seg || seg.startsWith('#') || /^cd(\s|$)/.test(seg) || /^(then|do|done|fi|else|esac|EOF|\}|\{)$/.test(seg)) continue;
    const sub = /^[A-Za-z_][A-Za-z0-9_]*=\$\((.*)/.exec(seg); // x=$(cmd ...)
    if (sub) seg = sub[1];
    if (/^(for|while|until|select)\s/.test(seg)) continue;
    seg = seg.replace(/^(if|do|then|else|time|sudo|nohup|command|exec|env)\s+/, '').replace(/^timeout\s+\S+\s+/, '');
    const w = seg.split(/\s+/).filter((x) => x && !/^[A-Za-z_][A-Za-z0-9_]*=/.test(x) && !x.startsWith('<<') && !x.startsWith('$('));
    if (!w.length) continue;
    w[0] = w[0].replace(/^.*\//, '').replace(/^\$\(/, '');
    if (!w[0] || /^[^a-zA-Z]/.test(w[0])) continue;
    const n = { npx: 3, npm: 3, pnpm: 3, yarn: 3, git: 2, gh: 3, adb: 2, xcrun: 3, docker: 2, node: 2, ionic: 3, ng: 2, aws: 3, bash: 2, sh: 2, pod: 2 }[w[0]] || 1;
    const parts = [w[0]];
    for (let i = 1; i < w.length && parts.length < n; i++) {
      if (/^[-<>$]/.test(w[i])) continue;
      parts.push(w[i].replace(/^.*\//, '').slice(0, 40));
    }
    return parts.join(' ');
  }
  return '(other)';
}
const isLimited = (cmd) => /\|\s*(head|tail|grep|rg|wc|jq|cut|awk|sed\s+-n|sort\s*\|\s*head)/.test(cmd) || /\s(--quiet|-q|--silent|-s)\b/.test(cmd);

function toolDetail(name, input) {
  input = input || {};
  if (name === 'Bash') return { key: cmdKey(input.command), cmd: String(input.command || '').slice(0, 300), limited: isLimited(String(input.command || '')) };
  if (name === 'Read' || name === 'Edit' || name === 'Write' || name === 'NotebookEdit') return { key: input.file_path || input.notebook_path || '' };
  if (name === 'Grep' || name === 'Glob') return { key: String(input.pattern || '').slice(0, 80) };
  return { key: '' };
}

// ---- baseline (first request) breakdown -------------------------------------
const MARKERS = [
  ['deferred tools', 'mcpList'], ['MCP Server Instructions', 'mcpInstr'],
  ['Available agent types', 'agents'], ['skills are available', 'skills'],
];
function splitBaseline(shape, blobs) {
  const parts = {};
  for (const b of shape.system || []) add(parts, 'system', (b.text || '').length);
  for (const t of shape.tools || []) add(parts, 'tooldef:' + t.name, JSON.stringify(t).length);
  for (const text of blobs) {
    if (!text) continue;
    // instruction files ("Contents of /path (...):")
    const re = /Contents of (\S+?)(?: \([^)]*\))?:\n/g; const hits = [];
    let m; while ((m = re.exec(text))) hits.push([m.index, m[1]]);
    if (hits.length) {
      add(parts, 'context', hits[0][0]);
      hits.forEach(([i, p], k) => {
        let end = k + 1 < hits.length ? hits[k + 1][0] : text.length;
        const close = text.indexOf('</system-reminder>', i); if (close > 0 && close < end) { add(parts, 'context', end - close); end = close; }
        add(parts, 'file:' + p, end - i);
      });
      continue;
    }
    const found = MARKERS.map(([mk, id]) => [text.indexOf(mk), id]).filter(([i]) => i >= 0).sort((a, b) => a[0] - b[0]);
    if (!found.length) { add(parts, 'context', text.length); continue; }
    add(parts, 'env', found[0][0]);
    found.forEach(([i, id], k) => {
      const end = k + 1 < found.length ? found[k + 1][0] : text.length;
      const sec = text.slice(i, end);
      if (id === 'skills') {
        let rest = sec.length;
        for (const line of sec.split('\n- ').slice(1)) {
          const name = line.split(':').slice(0, line.includes(':') && /^[\w-]+:[\w-]+:/.test(line) ? 2 : 1).join(':').trim();
          add(parts, 'skill:' + name, line.length + 3); rest -= line.length + 3;
        }
        add(parts, 'skills', Math.max(0, rest));
      } else if (id === 'mcpInstr') {
        const segs = sec.split('\n## '); add(parts, 'mcpInstr', segs[0].length);
        for (const s of segs.slice(1)) add(parts, 'mcpInstr:' + s.split('\n')[0].trim(), s.length + 4);
      } else if (id === 'mcpList') {
        let rest = sec.length;
        for (const line of sec.split('\n')) {
          const mm = /^mcp__([^_]+(?:_[^_]+)*?)__/.exec(line.trim());
          if (mm) { add(parts, 'mcpList:' + mm[1], line.length + 1); rest -= line.length + 1; }
        }
        add(parts, 'mcpList', Math.max(0, rest));
      } else add(parts, id, sec.length);
    });
  }
  return parts;
}

// ---- parsing with per-file cache (keyed by mtime) --------------------------
const cache = new Map();
function resultChars(content) {
  if (typeof content === 'string') return content.length;
  let n = 0;
  for (const b of Array.isArray(content) ? content : []) n += b && b.type === 'image' ? IMAGE_CHARS : (b && b.text ? b.text.length : 0);
  return n;
}
function promptText(content) {
  if (typeof content === 'string') return content.startsWith('<') ? '' : content;
  return (Array.isArray(content) ? content : []).filter((b) => b && b.type === 'text' && b.text && !b.text.startsWith('<')).map((b) => b.text).join('\n');
}

/**
 * Calls fn(line) for every line of a file, reading it in 1 MB chunks instead of all at once,
 * so memory stays low on large transcripts (a single file can be 70 MB+). Throws if the file can't be opened.
 */
const CHUNK = 1 << 20;
function forEachLine(file, fn) {
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.allocUnsafe(CHUNK);
  const dec = new StringDecoder('utf8'); // keeps multi-byte characters split across chunks intact
  let rest = '';
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, CHUNK, null);
      if (!n) break;
      const text = rest + dec.write(buf.subarray(0, n));
      let start = 0; let nl;
      while ((nl = text.indexOf('\n', start)) !== -1) { fn(text.slice(start, nl)); start = nl + 1; }
      rest = text.slice(start);
    }
    rest += dec.end();
    if (rest) fn(rest);
  } finally { fs.closeSync(fd); }
}

function loadFile(file, mtimeMs) {
  const hit = cache.get(file);
  if (hit && hit.mtimeMs === mtimeMs) return hit;
  const reqs = new Map(); const results = new Map();
  let title = '', branch = '', cwd = '', shape = null, firstAssistantSeen = false;
  const blobs = []; const prompts = []; const compacts = [];
  const fmt = { assistant: 0, usable: 0 }; // format check: assistant records vs. records with the usage fields WhyLimit needs
  const minT = Date.now() - MAX_DAYS * DAY;
  const onLine = (line) => {
    if (!line) return;
    // Real compaction marker (manual /compact or automatic when the context gets too long).
    if (line.includes('"subtype":"compact_boundary"')) {
      try {
        const d = JSON.parse(line); const m = d.compactMetadata || {};
        if (!d.isSidechain && d.timestamp) compacts.push({ t: Date.parse(d.timestamp), trigger: m.trigger === 'manual' ? 'manual' : 'auto', pre: m.preTokens || 0 });
      } catch { /* ignore */ }
      return;
    }
    if (line.startsWith('{"type":"ai-title"')) { try { title = JSON.parse(line).aiTitle || title; } catch { /* ignore */ } return; }
    if (!firstAssistantSeen) {
      if (!shape && line.startsWith('{"type":"api-request-shape"')) { try { shape = JSON.parse(line).shape; } catch { /* ignore */ } return; }
      if (line.startsWith('{"type":"api-request-blob"')) {
        try { const c = JSON.parse(line).message.content; for (const b of Array.isArray(c) ? c : []) if (b && b.text) blobs.push(b.text); } catch { /* ignore */ }
        return;
      }
    }
    if (line.includes('"type":"assistant"')) {
      let d; try { d = JSON.parse(line); } catch { return; }
      if (d.type === 'assistant') fmt.assistant++;
      if (d.type !== 'assistant' || !d.timestamp || !d.message) return;
      if (d.message.usage && typeof d.message.usage.output_tokens === 'number') fmt.usable++;
      firstAssistantSeen = true;
      if (d.gitBranch) branch = d.gitBranch; if (d.cwd) cwd = d.cwd;
      const t = Date.parse(d.timestamp);
      if (t < minT) return;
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
    if (line.includes('"tool_result"')) {
      let d; try { d = JSON.parse(line); } catch { return; }
      for (const b of Array.isArray(d.message && d.message.content) ? d.message.content : []) {
        if (b && b.type === 'tool_result') results.set(b.tool_use_id, resultChars(b.content));
      }
      return;
    }
    if (line.includes('"kind":"human"')) {
      let d; try { d = JSON.parse(line); } catch { return; }
      if (d.type === 'user' && !d.isSidechain && d.origin && d.origin.kind === 'human') {
        const p = promptText(d.message && d.message.content).trim();
        if (p) prompts.push({ t: Date.parse(d.timestamp) || 0, text: p.slice(0, 400) });
      }
    }
  };
  try { forEachLine(file, onLine); } catch { return { mtimeMs, reqs: [], results, title, prompts, branch, cwd, baseline: null, compacts, fmt: { assistant: 0, usable: 0 } }; }
  const val = {
    mtimeMs, title, branch, cwd, prompts: prompts.slice(-8), results, compacts, fmt,
    reqs: [...reqs.values()].filter((r) => r.usage).sort((a, b) => a.t - b.t),
    baseline: shape ? splitBaseline(shape, blobs) : null,
  };
  cache.set(file, val);
  return val;
}

// ---- data roots -----------------------------------------------------------------
// local = this machine's ~/.claude/projects. extra = copies of other machines' projects folders
// (whylimit.extraDirs). Extra roots count toward usage and quota but never drive the status bar.
const LOCAL_ROOT = path.join(os.homedir(), '.claude', 'projects');
let roots = { local: LOCAL_ROOT, extra: [] };
let projectAlias = '';
function setDataRoots({ local, extra } = {}) { roots = { local: local || LOCAL_ROOT, extra: (extra || []).filter(Boolean) }; }
/** Another machine stores the project under its own path; match it by the trailing folder name. */
function setProjectAlias(name) { projectAlias = name ? '-' + String(name).replace(/[^a-zA-Z0-9]/g, '-') : ''; }
function projectFiles(projectFilter, { localOnly = false } = {}) {
  const files = [];
  const scan = (root, match) => {
    let dirs = []; try { dirs = fs.readdirSync(root); } catch { /* none */ }
    for (const d of dirs) if (match(d)) walk(path.join(root, d), files);
  };
  scan(roots.local, (d) => !projectFilter || d.includes(projectFilter));
  if (!localOnly) {
    for (const r of roots.extra) scan(r, (d) => !projectFilter || d === projectFilter || (!!projectAlias && d.endsWith(projectAlias)));
  }
  return files;
}

/**
 * Cost of one request split by token type. Cache writes are priced by their real lifetime
 * (5-minute vs 1-hour, from usage.cache_creation); thinking is the part of output spent reasoning.
 * cwRate = average price of one cache-written token in this request (used by the top-down view).
 */
function parts(u, P) {
  const cwAll = u.cache_creation_input_tokens || 0;
  const cw1h = Math.min(cwAll, (u.cache_creation && u.cache_creation.ephemeral_1h_input_tokens) || 0);
  const cw = (cwAll - cw1h) * P.cw5 + cw1h * P.cw1h;
  const out = u.output_tokens || 0;
  const think = Math.min(out, (u.output_tokens_details && u.output_tokens_details.thinking_tokens) || 0);
  return {
    in: (u.input_tokens || 0) * P.in, cw, cr: (u.cache_read_input_tokens || 0) * P.cr, out: out * P.out,
    think: think * P.out, cwRate: cwAll ? cw / cwAll : P.cw5,
  };
}

/**
 * analyze({days, offsetDays, projectFilter, routineSkills})
 * Window = [now-(offset+days)d, now-offset d]. Fractional days are fine.
 */
/** Empty per-day summary: exactly the fields report.metricFor reads, so summaries can stand in for a full analysis. */
const liteNew = () => ({ total: 0, requests: 0, cacheReadByCtx: { long: 0 }, drivers: {}, baseline: { sum: 0, n: 0 }, bigCost: 0, routine: { bigCost: 0 }, autoCompacts: 0 });
/** Project folder name of a transcript (first folder under its data root). */
function projectOf(f) {
  for (const root of [roots.local, ...roots.extra]) {
    if (f.startsWith(root + path.sep)) return f.slice(root.length + 1).split(path.sep)[0];
  }
  return path.basename(path.dirname(f));
}

function analyze({ days = 7, offsetDays = 0, projectFilter = '', routineSkills = ROUTINE_SKILLS, keepTimes = false, lite = false } = {}) {
  const now = Date.now();
  const since = now - (offsetDays + days) * DAY;
  const until = now - offsetDays * DAY;
  const routine = new Set(routineSkills);
  const tier = tiers(); const refP = tier.ref && tier.ref.price;
  const bigByLabel = {};
  const R = {
    days, offsetDays, projectFilter, sessions: 0, requests: 0, total: 0,
    tokenType: {}, model: {}, agent: {}, skill: {}, mcp: {}, session: {}, day: {}, hour: {},
    ctx: null, modelCost: {}, cacheReadByCtx: {}, drivers: {}, format: { files: 0, assistant: 0, usable: 0 }, baseline: { sum: 0, n: 0 }, compactions: 0,
    autoCompact: { n: 0, preSum: 0 }, // compactions Claude had to do itself because the chat got too long
    longCtxSaving: 0, thinking: 0, priceSource: 'table',
    commands: {},        // cmdKey -> {cost, calls, chars, limited}
    reads: {},           // file -> {cost, calls, chars}
    repeats: [],         // {sid, kind, target, count, tokens}
    bigCost: 0, bigRefCost: 0, // cost on expensive models, and what the same usage would cost on the lighter reference model
    routine: { cost: 0, bigCost: 0, saving: 0, simpleCost: 0, bySkill: {} },
    sessionInfo: {},     // id -> {title, cost, peakCtx, turns, first, last, points, jumps, compactAt}
    latestBaseline: null, // {parts, tokens, t, title}
    times: keepTimes ? [] : null, // [t, cost] per request, for 5-hour blocks
    lite: lite ? {} : null,       // day -> project -> liteNew(), for the long-term daily summaries
  };
  const seen = new Set();
  const limCache = {};
  let latestT = 0;

  for (const f of projectFiles(projectFilter)) {
    let st; try { st = fs.statSync(f); } catch { continue; }
    if (st.mtimeMs < since) continue;
    const F = loadFile(f, st.mtimeMs);
    R.format.files++; R.format.assistant += F.fmt.assistant; R.format.usable += F.fmt.usable;
    const main = [];
    const proj = R.lite ? projectOf(f) : null;
    const L8 = (t) => { const d = (R.lite[day(t)] ||= {}); return (d[proj] ||= liteNew()); };
    /** One place for every top-down cost, so the daily summaries see exactly what the report sees. */
    const drv = (id, tok, cost, carry, t) => {
      const o = (R.drivers[id] ||= { cost: 0, tokens: 0, events: 0, carry: 0 });
      o.cost += cost; o.tokens += tok; o.events++; o.carry += carry;
      if (R.lite) { const x = L8(t); (x.drivers[id] ||= { cost: 0 }).cost += cost; }
    };
    const simple = isSimpleSession(F);
    for (const r of F.reqs) {
      if (r.t < since || r.t > until) continue;
      const key = r.session + '|' + r.t + '|' + (r.usage.output_tokens || 0) + '|' + ctxOf(r.usage);
      if (seen.has(key)) continue; seen.add(key);
      const P = priceOf(r.model); const p = parts(r.usage, P);
      if (P.source === 'fallback') R.priceSource = 'fallback';
      const c = p.in + p.cw + p.cr + p.out; if (!c) continue;
      const sid = r.session || path.basename(f);
      R.requests++; R.total += c;
      if (R.times) R.times.push([r.t, c]);
      add(R.tokenType, 'cacheRead', p.cr); add(R.tokenType, 'cacheWrite', p.cw);
      add(R.tokenType, 'output', p.out); add(R.tokenType, 'input', p.in); R.thinking += p.think;
      add(R.model, family(r.model), c);
      add(R.agent, r.side ? 'subagents' : 'main', c);
      add(R.session, sid, c);
      add(R.day, day(r.t), c);
      add(R.hour, hourKey(r.t), c);
      if (r.skill) add(R.skill, r.skill, c);
      if (r.mcp) add(R.mcp, r.mcp, c);
      // A request with a skill is routine only if that skill is on the list; without a skill, the session's shape decides.
      const isRoutine = r.skill ? routine.has(r.skill) : simple;
      const big = tier.isBig(r.model);
      let refCost = 0;
      if (big) {
        const q = parts(r.usage, refP); refCost = q.in + q.cw + q.cr + q.out;
        R.bigCost += c; R.bigRefCost += refCost; add(bigByLabel, modelLabel(r.model), c);
      }
      if (isRoutine) {
        R.routine.cost += c;
        if (r.skill) add(R.routine.bySkill, r.skill, c); else R.routine.simpleCost += c;
        if (big) R.routine.bigCost += c;
        if (big) R.routine.saving += Math.max(0, c - refCost);
      }
      const ctx = ctxOf(r.usage);
      const L = (limCache[r.model] ||= limitsFor(r.model));
      add(R.modelCost, r.model || '', c);
      add(R.cacheReadByCtx, bucketOf(ctx, L), p.cr);
      if (ctx > L.warn) R.longCtxSaving += (ctx - L.warn) * P.cr;
      const si = (R.sessionInfo[sid] ||= { title: '', cost: 0, peakCtx: 0, turns: 0, first: r.t, last: r.t, points: [], jumps: [], compactAt: [] });
      if (F.title && !si.title) si.title = F.title;
      si.cost += c; si.turns++; si.last = Math.max(si.last, r.t); si.first = Math.min(si.first, r.t);
      if (!r.side) { si.peakCtx = Math.max(si.peakCtx, ctx); si.lim = L; main.push({ r, P, cwRate: p.cwRate, ctx, sid }); }
      if (R.lite) {
        const x = L8(r.t);
        x.total += c; x.requests++;
        if (bucketOf(ctx, L) === 'long') x.cacheReadByCtx.long += p.cr;
        if (big) x.bigCost += c;
        if (isRoutine && big) x.routine.bigCost += c;
      }
    }
    if (!main.length) continue;
    const sid = main[0].sid; const si = R.sessionInfo[sid];

    if (F.baseline && main[0].r.t > latestT) {
      latestT = main[0].r.t;
      R.latestBaseline = { parts: F.baseline, tokens: main[0].ctx, t: main[0].r.t, title: F.title };
    }

    // Top-down: who put the context there, and how long is it carried?
    // Segment = run of turns between compactions. Compactions come from the transcript's
    // compact_boundary records; a >40% context drop without one (older transcripts, resumes)
    // still starts a new segment but is not counted as a compaction.
    const seg = []; let start = 0; let ci = 0;
    const cps = F.compacts.filter((c) => c.t >= since && c.t <= until);
    for (let i = 1; i <= main.length; i++) {
      let marker = null;
      while (i < main.length && ci < cps.length && cps[ci].t <= main[i].r.t) { if (cps[ci].t > main[i - 1].r.t) marker = cps[ci]; ci++; }
      if (i === main.length || marker || main[i].ctx < main[i - 1].ctx * 0.6) {
        if (marker) {
          R.compactions++; si.compactAt.push({ turn: i, trigger: marker.trigger });
          if (marker.trigger === 'auto') {
            R.autoCompact.n++; R.autoCompact.preSum += marker.pre || main[i - 1].ctx;
            if (R.lite) L8(marker.t).autoCompacts++;
          }
        }
        seg.push([start, i]); start = i;
      }
    }
    const readCount = {}, cmdCount = {};
    for (const [s, e] of seg) {
      for (let i = s; i < e; i++) {
        si.points.push(main[i].ctx);
        const prev = i === s ? 0 : main[i - 1].ctx;
        const delta = main[i].ctx - prev; if (delta <= 0) continue;
        const carryTurns = e - 1 - i;
        const unit = main[i].cwRate + main[i].P.cr * carryTurns; // cost per token added now: written once, re-read every later turn
        if (i === s) {
          const id = s === 0 ? 'baseline' : 'post-compact';
          if (s === 0) {
            R.baseline.sum += delta; R.baseline.n++;
            if (R.lite) { const x = L8(main[i].r.t); x.baseline.sum += delta; x.baseline.n++; }
          }
          drv(id, delta, delta * unit, carryTurns, main[i].r.t);
          if (s > 0) si.jumps.push({ turn: i, delta, label: id });
          continue;
        }
        // Part of the growth is Claude's own previous message (text + tool inputs);
        // the rest is tool results (or, without tools, the user's next message).
        const own = Math.min(delta, main[i - 1].r.usage.output_tokens || 0);
        const rest = delta - own;
        const bump = (id, tok) => drv(id, tok, tok * unit, carryTurns, main[i].r.t);
        if (own > 0) bump('assistant', own);
        const calls = main[i - 1].r.calls;
        const sizes = calls.map((c) => F.results.get(c.id) || 0);
        const sum = sizes.reduce((a, b) => a + b, 0);
        if (rest <= 0) continue;
        if (!calls.length) { bump('text', rest); continue; }
        let best = null;
        calls.forEach((c, k) => {
          const share = sum > 0 ? sizes[k] / sum : 1 / calls.length;
          const tok = rest * share; const cost = tok * unit;
          const id = driverId(c.name);
          drv(id, tok, cost, carryTurns, main[i].r.t);
          if (c.name === 'Bash') {
            const x = (R.commands[c.key] ||= { cost: 0, calls: 0, tokens: 0, limited: 0, example: c.cmd });
            x.cost += cost; x.calls++; x.tokens += sizes[k] / CHARS_PER_TOKEN; if (c.limited) x.limited++;
            const ck = c.cmd; (cmdCount[ck] ||= { n: 0, tok: 0 }).n++; cmdCount[ck].tok += sizes[k] / CHARS_PER_TOKEN;
          } else if (c.name === 'Read' && c.key) {
            const x = (R.reads[c.key] ||= { cost: 0, calls: 0, tokens: 0 });
            x.cost += cost; x.calls++; x.tokens += sizes[k] / CHARS_PER_TOKEN;
            (readCount[c.key] ||= { n: 0, tok: 0 }).n++; readCount[c.key].tok += sizes[k] / CHARS_PER_TOKEN;
          }
          if (!best || tok > best.tok) best = { tok, c };
        });
        si.jumps.push({ turn: i, delta: rest, label: driverId(best.c.name), detail: best.c.name === 'Bash' ? best.c.cmd : best.c.key });
      }
    }
    for (const [k, v] of Object.entries(readCount)) if (v.n >= 3) R.repeats.push({ sid, kind: 'read', target: k, count: v.n, tokens: (v.tok * (v.n - 1)) / v.n });
    for (const [k, v] of Object.entries(cmdCount)) if (v.n >= 3 && v.tok / v.n > 300) R.repeats.push({ sid, kind: 'bash', target: k, count: v.n, tokens: (v.tok * (v.n - 1)) / v.n });
  }
  for (const si of Object.values(R.sessionInfo)) {
    si.jumps = si.jumps.sort((a, b) => b.delta - a.delta).slice(0, 6).sort((a, b) => a.turn - b.turn);
  }
  R.repeats.sort((a, b) => b.tokens - a.tokens);
  R.sessions = Object.keys(R.sessionInfo).length;
  // Labels in the UI use the thresholds of the model that cost the most in this period.
  const top = Object.entries(R.modelCost).sort((a, b) => b[1] - a[1])[0];
  R.ctx = limitsFor(top ? top[0] : null);
  // Which model is the lighter reference, which expensive ones were used, and how much pricier they really were.
  R.tier = {
    ref: tier.ref ? tier.ref.label : null,
    big: Object.entries(bigByLabel).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => k),
    ratio: R.bigRefCost > 0 ? R.bigCost / R.bigRefCost : 0,
  };
  return R;
}

/** The most recently written main-session transcript. */
function latestFile(projectFilter = '') {
  let best = null;
  for (const f of projectFiles(projectFilter, { localOnly: true })) {
    if (f.includes(`${path.sep}subagents${path.sep}`)) continue;
    let st; try { st = fs.statSync(f); } catch { continue; }
    if (!best || st.mtimeMs > best.mtimeMs) best = { f, mtimeMs: st.mtimeMs, size: st.size };
  }
  return best;
}

/** Model of the last main-session reply before line i (used after a compaction, which has no usage). */
function lastModel(lines, i) {
  for (let j = i - 1; j >= 0; j--) {
    const l = lines[j];
    if (!l.includes('"type":"assistant"') || l.includes('"isSidechain":true')) continue;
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
function sessionTail(file, mtimeMs, size) {
  const len = Math.min(size, 600 * 1024);
  const buf = Buffer.alloc(len);
  const fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, buf, 0, len, size - len); } finally { fs.closeSync(fd); }
  const lines = buf.toString('utf8').split('\n');
  let switched = null; let title = '';
  for (const l of lines) if (l.startsWith('{"type":"ai-title"')) { try { title = JSON.parse(l).aiTitle || title; } catch { /* partial */ } }
  const base = { ageMs: Date.now() - mtimeMs, title, sid: path.basename(file, '.jsonl'), file };
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (!switched && l.includes('local-command-stdout>Set model to')) { const m = MODEL_SWITCH.exec(l); if (m) switched = m[1]; }
    // /compact writes a boundary record but no assistant usage until the next reply,
    // so a boundary newer than the last usage means the context is now the post-compact size.
    if (l.includes('"subtype":"compact_boundary"') && !l.includes('"isSidechain":true')) {
      try {
        const m = JSON.parse(l).compactMetadata || {};
        if (m.postTokens > 0) return { ...base, ctx: m.postTokens, compacted: true, model: switched || lastModel(lines, i) };
      } catch { /* partial first line */ }
      continue;
    }
    if (!l.includes('"type":"assistant"') || l.includes('"isSidechain":true')) continue;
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
      const rel = F.cwd && c.key.startsWith(F.cwd + '/') ? c.key.slice(F.cwd.length + 1) : c.key;
      const i = edited.indexOf(rel); if (i >= 0) edited.splice(i, 1); edited.push(rel);
    }
  }
  const last = F.reqs.filter((r) => !r.side).pop();
  return { title: F.title, branch: F.branch, prompts: F.prompts.slice(-4).map((p) => p.text), edited: edited.slice(-15), ctx: last ? ctxOf(last.usage) : 0 };
}

module.exports = { analyze, projectFiles, forEachLine, currentContext, currentContexts, handoffFacts, setContextLimits, setLearnedLimits, limitsFor, learnCompactPoints, priceOf, parts, setDataRoots, setProjectAlias, cmdKey, FALLBACK, SOFT_CTX, DAY, ROUTINE_SKILLS, CHARS_PER_TOKEN };

if (require.main === module) {
  const days = Number(process.argv[2]) || 7;
  const R = analyze({ days, projectFilter: process.argv[3] || '' });
  for (const s of Object.values(R.sessionInfo)) delete s.points;
  console.log(JSON.stringify(R, null, 1));
}
