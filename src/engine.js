'use strict';
// Everything that reads transcripts, with no VS Code dependency. extension.js calls these functions
// through worker.js, so heavy analysis runs on a background thread and never freezes VS Code.
// Each call receives the settings it needs (`conf`) and the stored state it needs (`input`),
// and returns plain data; extension.js persists whatever comes back.
//
// conf = { workspace, projectName, scope: 'workspace' | 'all', days, extraDirs, warnK, alertK, routineSkills }
const fs = require('fs');
const path = require('path');
const A = require('./analyzer');
const { buildReport, beforeAfter, fiveHourBlocks, RULE_MARKER } = require('./report');
const { estimateQuota, ingestAuto } = require('./quota');
const { readClaudeState, retention } = require('./claude-state');
const history = require('./history');

const { DAY } = require('./constants');
const P = require('./paths');
const LEARN_EVERY_MS = 30 * 60e3;
// One window for both: a session written within it counts as running, and once nothing has been
// written for this long the status bar goes idle. They must not drift apart.
const ACTIVE_MS = 10 * 60e3;
const IDLE_MS = ACTIVE_MS;

const projectFilter = (c) => (c.scope === 'workspace' && c.workspace ? c.workspace.replace(/[^a-zA-Z0-9]/g, '-') : '');
/**
 * The open folder has never been used with Claude Code: show all projects instead of an empty page.
 * Returns the conf to use and whether it fell back.
 */
function effective(c) {
  const pf = projectFilter(c);
  if (!pf) return { c, fellBack: false };
  let has = true; try { has = A.projectFiles(pf).length > 0; } catch { /* keep the project */ }
  return has ? { c, fellBack: false } : { c: { ...c, scope: 'all' }, fellBack: true };
}
const aliasOf = (c) => (c.projectName ? '-' + c.projectName.replace(/[^a-zA-Z0-9]/g, '-') : '');

// ---------------------------------------------------------------- configuration
let learnedAt = 0; let learnedKey = '';
/** Data folders, project alias, thresholds; re-learns auto-compaction points every 30 minutes or when folders change. */
function configure(c) {
  A.setDataRoots({ extra: c.extraDirs || [] });
  A.setProjectAlias(c.projectName || '');
  A.setContextLimits(c.warnK || 0, c.alertK || 0);
  const key = JSON.stringify(c.extraDirs || []);
  if (Date.now() - learnedAt > LEARN_EVERY_MS || key !== learnedKey) {
    learnedAt = Date.now(); learnedKey = key;
    try { A.setLearnedLimits(A.learnCompactPoints()); } catch { /* keep previous */ }
  }
}

// ---------------------------------------------------------------- quota
let quotaCache = { at: 0, key: '', times: null };
/** Request times of the last 14 days, all projects (the limit is account-wide). */
function quotaTimes(c, maxAgeMs) {
  const key = JSON.stringify(c.extraDirs || []);
  if (!quotaCache.times || quotaCache.key !== key || Date.now() - quotaCache.at > maxAgeMs) {
    quotaCache = { at: Date.now(), key, times: A.analyze({ days: 14, keepTimes: true, routineSkills: c.routineSkills }).times };
  }
  return quotaCache.times;
}
/** Adds Claude Code's newest real figure to the comparison points; `changed` tells the caller to store them. */
function syncCalib(calib) {
  try {
    const next = ingestAuto(calib || [], readClaudeState().util);
    return next ? { calib: next, changed: true } : { calib: calib || [], changed: false };
  } catch { return { calib: calib || [], changed: false }; }
}

// ---------------------------------------------------------------- "I did this" detection
// Exact: the marker that WhyLimit's copy request asks Claude to keep at the end of the rule.
// Fallback: recognisable wording, for rules written before markers existed or by hand.
const RULE_SIGNS = {
  bash: /limit (the )?(command )?output|giới hạn (kết quả|output)/i,
  read: /offset\/limit|grep to locate|do not re-read files|không đọc lại file/i,
  assistant: /keep responses concise|no long preambles|trả lời ngắn gọn/i,
};
const normName = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const sameServer = (a, b) => { const x = normName(a), y = normName(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };

function claudeMdTexts(c) {
  const ws = c.workspace;
  const files = [P.CLAUDE_MD, ws && path.join(ws, 'CLAUDE.md'), ws && path.join(ws, '.claude', 'CLAUDE.md')].filter(Boolean);
  return files.map((f) => { try { return { text: fs.readFileSync(f, 'utf8'), mtime: fs.statSync(f).mtimeMs }; } catch { return null; } }).filter(Boolean);
}

/** New auto-detected entries for the suggestions on screen (not yet tracked, not dismissed). */
function detectDone(c, rep, R, applied, dismissed) {
  const have = new Set((applied || []).map((x) => x.key));
  const skip = new Set(dismissed || []);
  let texts = null;
  const added = [];
  for (const a of rep.actions) {
    const key = a.id + (a.server ? ':' + a.server : '');
    if (have.has(key) || skip.has(key)) continue;
    let at = 0; let how = '';
    if (RULE_SIGNS[a.id]) {
      texts ||= claudeMdTexts(c);
      const exact = texts.find((x) => x.text.includes(RULE_MARKER(a.id)));
      const hit = exact || texts.find((x) => RULE_SIGNS[a.id].test(x.text));
      if (hit) { at = Math.min(hit.mtime, Date.now()); how = exact ? 'marker' : 'wording'; }
    } else if (a.id === 'mcp') {
      // Exact: Claude Code's own list of servers turned off for this project (via /mcp).
      const off = (readClaudeState().mcpDisabled || {})[c.workspace] || [];
      const inBaseline = (names) => names.some((n) => sameServer(n, a.server));
      const baseNames = R.latestBaseline ? Object.keys(R.latestBaseline.parts).filter((k) => k.startsWith('mcpInstr:') || k.startsWith('mcpList:')).map((k) => k.split(':').slice(1).join(':')) : [];
      if (off.some((n) => sameServer(n, a.server))) {
        at = R.latestBaseline && baseNames.length && !inBaseline(baseNames) ? R.latestBaseline.t : Date.now(); how = 'settings';
      } else if (baseNames.length && !inBaseline(baseNames)) { at = R.latestBaseline.t; how = 'startup'; }
    }
    if (at) added.push({ key, a: { id: a.id, server: a.server || null }, at, auto: true, how });
  }
  return added;
}

/** Before/after for each tracked entry; falls back to stored daily summaries when old transcripts are gone. */
function evaluateApplied(c, list) {
  const pf = projectFilter(c);
  let stored = null;
  return list.map((x) => {
    const daysSince = (Date.now() - x.at) / DAY;
    if (daysSince < 1) return { ...x, pending: true };
    /** @type {{ total: number, requests: number, [k: string]: any }} */
    let before = A.analyze({ days: 7, offsetDays: daysSince, projectFilter: pf, routineSkills: c.routineSkills });
    if (!before.total) {
      stored ||= history.load();
      before = history.range(stored, x.at - 7 * DAY, x.at, pf, aliasOf(c)) || before;
    }
    const after = A.analyze({ days: Math.min(daysSince, 30), projectFilter: pf, routineSkills: c.routineSkills });
    return { ...x, ba: before.total && after.total ? beforeAfter(x.a, before, after) : null };
  });
}

// ---------------------------------------------------------------- format check
/**
 * Problems that suggest Claude Code changed a format WhyLimit reads, so numbers may be wrong:
 * 'transcripts' = replies found but most lack the usage fields; 'claudeJson' = ~/.claude.json lacks every field used.
 */
function formatIssues(R) {
  const out = [];
  const f = R.format || {};
  if (f.assistant >= 20 && f.usable / f.assistant < 0.5) out.push('transcripts');
  try {
    if (fs.existsSync(P.CLAUDE_JSON) && !readClaudeState().known) out.push('claudeJson');
  } catch { /* ignore */ }
  return out;
}

// ---------------------------------------------------------------- entry points
/**
 * Full analysis for the panel, export and weekly digest.
 * input = { applied, dismissed, calib, days? }
 * Returns { R, rep, days, scope, projectName, state, added, calib|null }.
 */
function compute(c0, input = {}) {
  configure(c0);
  const { c, fellBack } = effective(c0);
  const days = input.days || c.days || 7;
  const pf = projectFilter(c);
  const R = A.analyze({ days, projectFilter: pf, routineSkills: c.routineSkills });
  const prev = A.analyze({ days, offsetDays: days, projectFilter: pf, routineSkills: c.routineSkills });
  const sync = syncCalib(input.calib);
  let Q = null, times = null;
  try { times = quotaTimes(c, 0); Q = estimateQuota({ times, calib: sync.calib }); } catch { /* quota is optional */ }
  const rep = buildReport(R, prev, { quota: Q });
  try { rep.five = fiveHourBlocks(times); } catch { rep.five = null; }
  rep.formatIssues = formatIssues(R);
  try { rep.signedIn = readClaudeState().signedIn; } catch { rep.signedIn = null; }
  rep.hasHistory = fellBack || !rep.empty || A.projectFiles('').length > 0;
  const added = detectDone(c, rep, R, input.applied, input.dismissed);
  const applied = [...(input.applied || []), ...added];
  let handoff = null; try { handoff = A.handoffFacts(pf); } catch { /* ignore */ }
  const state = { applied: evaluateApplied(c, applied), handoff };
  try {
    let H = history.load();
    // First run: build the daily summaries now, so the weekly chart does not wait for the background job.
    if (!Object.keys(H.days).length) H = history.update({ analyze: A.analyze, retentionDays: retention().days }).data;
    const weeks = history.weekly(H, { projectFilter: pf, alias: pf ? aliasOf(c) : '' });
    state.history = { weeks, retention: retention(), weekBudget: Q && Q.week && Q.week.budget ? Q.week.budget : 0 };
  } catch { state.history = null; }
  return { R, rep, days, scope: c.scope, fellBack, projectName: c.projectName, state, added, calib: sync.changed ? sync.calib : null };
}

/**
 * Status bar: every main session written in the last 10 minutes,
 * each with its own model's thresholds, plus the quota. input = { calib }.
 */
function status(c0, input = {}) {
  configure(c0);
  const { c } = effective(c0);
  const pf = projectFilter(c);
  let sessions = [];
  try { sessions = A.currentContexts(pf, ACTIVE_MS); } catch { /* ignore */ }
  if (!sessions.length) {
    try { const s = A.currentContext(pf); if (s && s.ageMs <= IDLE_MS) sessions = [s]; } catch { /* ignore */ }
  }
  sessions = sessions.map((s) => {
    const lim = A.limitsFor(s.model);
    const level = s.ctx >= lim.alert ? 'bad' : s.ctx >= lim.warn ? 'warn' : 'ok';
    return { sid: s.sid, title: s.title, ctx: s.ctx, model: s.model, ageMs: s.ageMs, compacted: !!s.compacted, level, lim: { warn: lim.warn, alert: lim.alert, source: lim.source, fullK: lim.fullK, minK: lim.minK, maxK: lim.maxK } };
  });
  const sync = syncCalib(input.calib);
  let Q = null;
  try { Q = estimateQuota({ times: quotaTimes(c, 2 * 60e3), calib: sync.calib }); } catch { /* ignore */ }
  const defaults = A.limitsFor(null);
  let signedIn = null; try { signedIn = readClaudeState().signedIn; } catch { /* ignore */ }
  return { sessions, Q, signedIn, defaults: { warn: defaults.warn, alert: defaults.alert, source: defaults.source, fullK: 0 }, calib: sync.changed ? sync.calib : null };
}

function handoff(c) { configure(c); return A.handoffFacts(projectFilter(effective(c).c)); }

/** For the one-time welcome: how many sessions exist, over how many days, and the retention setting. */
function welcome(c) {
  configure(c);
  const files = A.projectFiles('').filter((f) => !f.split(/[\\/]/).includes('subagents')); // sessions, not their helper agents
  let oldest = Date.now();
  for (const f of files) { try { oldest = Math.min(oldest, fs.statSync(f).mtimeMs); } catch { /* gone */ } }
  const r = retention();
  return { sessions: files.length, days: files.length ? Math.max(1, Math.min(r.days, Math.ceil((Date.now() - oldest) / DAY))) : 0, retention: r };
}

/** Total of the last 7 days (all projects), to check a typed /usage figure has data behind it. */
function lastWeekTotal(c) { configure(c); return A.analyze({ days: 7, routineSkills: c.routineSkills }).total; }

/** Fill missing daily summaries. Returns the number of days added. */
function updateHistory(c) {
  configure(c);
  return history.update({ analyze: A.analyze, retentionDays: retention().days }).added;
}

module.exports = { compute, status, handoff, welcome, lastWeekTotal, updateHistory, detectDone, formatIssues, projectFilter };
