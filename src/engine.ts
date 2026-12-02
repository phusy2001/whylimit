// Everything that reads transcripts, with no VS Code dependency. extension.ts calls these functions
// through worker.ts, so heavy analysis runs on a background thread and never freezes VS Code.
// Each call receives the settings it needs (`conf`) and the stored state it needs (`input`),
// and returns plain data; extension.ts persists whatever comes back.
//
// conf = { workspace, projectName, scope: 'workspace' | 'all', days, extraDirs, warnK, alertK, routineSkills }

import * as fs from 'fs';
import * as path from 'path';
import * as A from './analyzer';
import { buildReport, beforeAfter, detectSpike, fiveHourBlocks, actionKey, actionServer, RULE_MARKER } from './report';
import { estimateQuota, ingestAuto } from './quota';
import { readClaudeState, retention } from './claude-state';
import { reconcileNote, GAP_MIN_SESSIONS, GAP_MIN_COST, GAP_WARN } from './costmode';
import * as history from './history';
import { DAY } from './constants';
import * as P from './paths';
import type { AnalysisResult, AppliedEntry, AppliedView, CalibPoint, ComputeInput, ComputeResult, ComputeState, Config, CostPoint, FormatInfo, HistoryData, Level, MetricSource, Quota, Report, StatusResult } from './types';
const LEARN_EVERY_MS = 30 * 60e3;
// One window for both: a session written within it counts as running, and once nothing has been
// written for this long the status bar goes idle. They must not drift apart.
const ACTIVE_MS = 10 * 60e3;
const IDLE_MS = ACTIVE_MS;

const projectFilter = (c: Pick<Config, 'scope'|'workspace'>) => (c.scope === 'workspace' && c.workspace ? c.workspace.replace(/[^a-zA-Z0-9]/g, '-') : '');
/**
 * The open folder has never been used with Claude Code: show all projects instead of an empty page.
 * Returns the conf to use and whether it fell back.
 */
function effective(c: Config): { c: Config; fellBack: boolean } {
  const pf = projectFilter(c);
  if (!pf) return { c, fellBack: false };
  let has = true; try { has = A.projectFiles(pf).length > 0; } catch { /* keep the project */ }
  return has ? { c, fellBack: false } : { c: { ...c, scope: 'all' }, fellBack: true };
}
const aliasOf = (c: { projectName?: string }) => (c.projectName ? '-' + c.projectName.replace(/[^a-zA-Z0-9]/g, '-') : '');

// ---------------------------------------------------------------- configuration
let learnedAt = 0; let learnedKey = '';
/** Data folders, project alias, thresholds; re-learns auto-compaction points every 30 minutes or when folders change. */
function configure(c: Pick<Config, 'extraDirs'|'projectName'|'warnK'|'alertK'>) {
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
let quotaCache: { at: number; key: string; times: CostPoint[] | null } = { at: 0, key: '', times: null };
/** Request times of the last 14 days, all projects (the limit is account-wide). */
function quotaTimes(c: Pick<Config, 'extraDirs'|'routineSkills'>, maxAgeMs: number) {
  const key = JSON.stringify(c.extraDirs || []);
  if (!quotaCache.times || quotaCache.key !== key || Date.now() - quotaCache.at > maxAgeMs) {
    quotaCache = { at: Date.now(), key, times: A.analyze({ days: 14, keepTimes: true, routineSkills: c.routineSkills }).times };
  }
  return quotaCache.times;
}
/** Adds Claude Code's newest real figure to the comparison points; `changed` tells the caller to store them. */
function syncCalib(calib: CalibPoint[] | undefined): { calib: CalibPoint[]; changed: boolean } {
  try {
    const next = ingestAuto(calib || [], readClaudeState().util);
    return next ? { calib: next, changed: true } : { calib: calib || [], changed: false };
  } catch { return { calib: calib || [], changed: false }; }
}

// ---------------------------------------------------------------- "I did this" detection
// Exact: the marker that WhyLimit's copy request asks Claude to keep at the end of the rule.
// Fallback: recognisable wording, for rules written before markers existed or by hand.
const RULE_SIGNS: Record<string, RegExp> = {
  bash: /limit (the )?(command )?output|giới hạn (kết quả|output)/i,
  read: /offset\/limit|grep to locate|do not re-read files|không đọc lại file/i,
  assistant: /keep responses concise|no long preambles|trả lời ngắn gọn/i,
};
const normName = (s: unknown) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const sameServer = (a: unknown, b: unknown) => { const x = normName(a), y = normName(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };

function claudeMdTexts(c: { workspace?: string }): { text: string; mtime: number }[] {
  const ws = c.workspace;
  const files = [P.CLAUDE_MD, ws && path.join(ws, 'CLAUDE.md'), ws && path.join(ws, '.claude', 'CLAUDE.md')].filter((f): f is string => !!f);
  const out: { text: string; mtime: number }[] = [];
  for (const f of files) { try { out.push({ text: fs.readFileSync(f, 'utf8'), mtime: fs.statSync(f).mtimeMs }); } catch { /* missing */ } }
  return out;
}

/** New auto-detected entries for the suggestions on screen (not yet tracked, not dismissed). */
function detectDone(c: Pick<Config, 'workspace'>, rep: Pick<Report, 'actions'>, R: Pick<AnalysisResult, 'latestBaseline'>, applied: AppliedEntry[] | undefined, dismissed: string[] | undefined): AppliedEntry[] {
  const have = new Set((applied || []).map((x) => x.key));
  const skip = new Set(dismissed || []);
  let texts: { text: string; mtime: number }[] | null = null;
  const added: AppliedEntry[] = [];
  for (const a of rep.actions) {
    const key = actionKey(a);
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
      const inBaseline = (names: string[]) => names.some((n) => sameServer(n, a.server));
      const baseNames = R.latestBaseline ? Object.keys(R.latestBaseline.parts).filter((k) => k.startsWith('mcpInstr:') || k.startsWith('mcpList:')).map((k) => k.split(':').slice(1).join(':')) : [];
      const missing = R.latestBaseline && baseNames.length && !inBaseline(baseNames) ? R.latestBaseline : null;
      if (off.some((n) => sameServer(n, a.server))) {
        at = missing ? missing.t : Date.now(); how = 'settings';
      } else if (missing) { at = missing.t; how = 'startup'; }
    }
    if (at) added.push({ key, a: { id: a.id, server: actionServer(a) || null }, at, auto: true, how });
  }
  return added;
}

/** Before/after for each tracked entry; falls back to stored daily summaries when old transcripts are gone. */
function evaluateApplied(c: Pick<Config, 'scope'|'workspace'|'projectName'|'routineSkills'>, list: AppliedEntry[]): AppliedView[] {
  const pf = projectFilter(c);
  let stored: HistoryData | null = null;
  return list.map((x) => {
    const daysSince = (Date.now() - x.at) / DAY;
    if (daysSince < 1) return { ...x, pending: true };
    let before: MetricSource = A.analyze({ days: 7, offsetDays: daysSince, projectFilter: pf, routineSkills: c.routineSkills });
    if (!before.total) {
      stored ||= history.load();
      before = history.range(stored, x.at - 7 * DAY, x.at, pf, aliasOf(c)) || before;
    }
    const after = A.analyze({ days: Math.min(daysSince, 30), projectFilter: pf, routineSkills: c.routineSkills });
    return { ...x, ba: before.total && after.total ? beforeAfter(x.a, before, after) : null };
  });
}

// ---------------------------------------------------------------- format check
const FALLBACK_WARN = 0.1, FALLBACK_MIN_COST = 1;   // warn when >= 10% of the cost was priced with fixed prices, once that is at least $1
// GAP_MIN_COST (costmode.ts): warn too when our figures differ from Claude Code's by >= 15% (plain sessions already differ by 5-9% on real data) over enough sessions
type FormatSource = { format?: Partial<AnalysisResult['format']> } & Partial<Pick<AnalysisResult, 'requests' | 'total' | 'priceFallback' | 'reconcile' | 'unknownCost'>>;
/**
 * Problems that suggest Claude Code changed a format WhyLimit reads, so numbers may be wrong:
 * 'transcripts' = replies found but most lack the usage fields; 'claudeJson' = ~/.claude.json lacks every field used;
 * 'priceTable' = it is recognised but has no prices; 'priceFallback' = a real share of the cost uses fixed prices;
 * 'reconcileTokens' = our token counts differ from Claude Code's own totals (a parsing problem);
 * 'reconcileCost' = tokens agree but the cost does not (a price problem); 'unknownCost' = Claude Code itself has no price for a model.
 */
function formatIssues(R: FormatSource): string[] {
  const out: string[] = [];
  const f = { assistant: 0, usable: 0, ...R.format };
  if (f.assistant >= 20 && f.usable / f.assistant < 0.5) out.push('transcripts');
  try {
    if (fs.existsSync(P.CLAUDE_JSON)) {
      const S = readClaudeState();
      if (!S.known) out.push('claudeJson');
      else if (!Object.keys(S.prices).length && (R.requests || 0) > 0) out.push('priceTable');
    }
  } catch { /* ignore */ }
  const fb = R.priceFallback;
  if (!out.includes('priceTable') && fb && fb.share >= FALLBACK_WARN && fb.cost >= FALLBACK_MIN_COST) out.push('priceFallback');
  const rc = R.reconcile;
  if (rc && rc.sessions >= GAP_MIN_SESSIONS && rc.theirCost >= GAP_MIN_COST) {
    if (rc.tokenGap >= GAP_WARN) out.push('reconcileTokens'); else if (rc.costGap >= GAP_WARN) out.push('reconcileCost');
  }
  if (R.unknownCost && R.unknownCost.sessions > 0) out.push('unknownCost');
  return out;
}

/** What the format messages quote: the newest Claude Code version seen, the models and gaps involved, unknown usage keys. */
function formatInfo(R: FormatSource): FormatInfo {
  const f = R.format || {}; const rc = R.reconcile;
  return {
    version: f.version || '',
    models: (R.priceFallback && R.priceFallback.models) || [],
    fallbackShare: (R.priceFallback && R.priceFallback.share) || 0,
    fastShare: f.usable ? (f.nonStandardSpeed || 0) / f.usable : 0,
    tokenGap: rc ? rc.tokenGap : 0, costGap: rc ? rc.costGap : 0,
    worst: rc ? rc.worst.map((x) => x[0]) : [],
    unknownCostModels: (R.unknownCost && R.unknownCost.models) || [],
    keys: Object.entries(f.unknownKeys || {}).sort((x, y) => y[1] - x[1]).slice(0, 5),
  };
}

// ---------------------------------------------------------------- entry points
/**
 * Full analysis for the panel, export and weekly digest.
 * input = { applied, dismissed, calib, days? }
 * Returns { R, rep, days, scope, projectName, state, added, calib|null }.
 */
function compute(c0: Config, input: ComputeInput = {}): ComputeResult {
  configure(c0);
  const { c, fellBack } = effective(c0);
  const days = input.days || c.days || 7;
  const pf = projectFilter(c);
  const R = A.analyze({ days, projectFilter: pf, routineSkills: c.routineSkills });
  const prev = A.analyze({ days, offsetDays: days, projectFilter: pf, routineSkills: c.routineSkills });
  const sync = syncCalib(input.calib);
  let Q: Quota | null = null;
  let times: CostPoint[] | null = null;
  try { times = quotaTimes(c, 0); Q = estimateQuota({ times, calib: sync.calib }); } catch { /* quota is optional */ }
  const rep = buildReport(R, prev, { quota: Q });
  try { rep.five = fiveHourBlocks(times); } catch { rep.five = null; }
  try { rep.spike = detectSpike(times); } catch { rep.spike = null; }
  rep.formatIssues = formatIssues(R);
  rep.formatInfo = formatInfo(R);
  rep.costGapPct = reconcileNote(R.reconcile);
  try { rep.signedIn = readClaudeState().signedIn; } catch { rep.signedIn = null; }
  rep.hasHistory = fellBack || !rep.empty || A.projectFiles('').length > 0;
  const added = detectDone(c, rep, R, input.applied, input.dismissed);
  const applied = [...(input.applied || []), ...added];
  let handoff = null; try { handoff = A.handoffFacts(pf); } catch { /* ignore */ }
  const state: ComputeState = { applied: evaluateApplied(c, applied), handoff };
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
function status(c0: Config, input: { calib?: CalibPoint[] } = {}): StatusResult {
  configure(c0);
  const { c } = effective(c0);
  const pf = projectFilter(c);
  let sessions: ReturnType<typeof A.currentContexts> = [];
  try { sessions = A.currentContexts(pf, ACTIVE_MS); } catch { /* ignore */ }
  if (!sessions.length) {
    try { const s = A.currentContext(pf); if (s && s.ageMs <= IDLE_MS) sessions = [s]; } catch { /* ignore */ }
  }
  const list = sessions.map((s) => {
    const lim = A.limitsFor(s.model);
    const level: Level = s.ctx >= lim.alert ? 'bad' : s.ctx >= lim.warn ? 'warn' : 'ok';
    return { sid: s.sid, title: s.title, ctx: s.ctx, model: s.model, ageMs: s.ageMs, compacted: !!s.compacted, level, lim: { warn: lim.warn, alert: lim.alert, source: lim.source, fullK: lim.fullK, minK: lim.minK, maxK: lim.maxK } };
  });
  const sync = syncCalib(input.calib);
  let Q: Quota | null = null;
  let spike = null;
  try { const times = quotaTimes(c, 2 * 60e3); Q = estimateQuota({ times, calib: sync.calib }); spike = detectSpike(times); } catch { /* ignore */ }
  const defaults = A.limitsFor(null);
  let signedIn = null; try { signedIn = readClaudeState().signedIn; } catch { /* ignore */ }
  return { sessions: list, Q, signedIn, spike, defaults: { warn: defaults.warn, alert: defaults.alert, source: defaults.source, fullK: 0 }, calib: sync.changed ? sync.calib : null };
}

function handoff(c: Config) { configure(c); return A.handoffFacts(projectFilter(effective(c).c)); }

/** For the one-time welcome: how many sessions exist, over how many days, and the retention setting. */
function welcome(c: Config) {
  configure(c);
  const files = A.projectFiles('').filter((f) => !f.split(/[\\/]/).includes('subagents')); // sessions, not their helper agents
  let oldest = Date.now();
  for (const f of files) { try { oldest = Math.min(oldest, fs.statSync(f).mtimeMs); } catch { /* gone */ } }
  const r = retention();
  return { sessions: files.length, days: files.length ? Math.max(1, Math.min(r.days, Math.ceil((Date.now() - oldest) / DAY))) : 0, retention: r };
}

/** Total of the last 7 days (all projects), to check a typed /usage figure has data behind it. */
function lastWeekTotal(c: Config) { configure(c); return A.analyze({ days: 7, routineSkills: c.routineSkills }).total; }

/** Fill missing daily summaries. Returns the number of days added. */
function updateHistory(c: Config) {
  configure(c);
  return history.update({ analyze: A.analyze, retentionDays: retention().days }).added;
}

export { compute, status, handoff, welcome, lastWeekTotal, updateHistory, detectDone, formatIssues, formatInfo, projectFilter };
