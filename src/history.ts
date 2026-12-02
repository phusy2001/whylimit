// Long-term daily summaries, kept by WhyLimit itself so trends and before/after survive
// Claude Code deleting old transcripts (cleanupPeriodDays, 30 days by default).
//
// File: ~/.claude/whylimit/daily.json
//   { version: 1, days: { 'YYYY-MM-DD': { '<project folder>': lite } } }
// `lite` holds exactly the fields report.metricFor reads (see analyzer liteNew), a few hundred bytes per project-day.
// Only complete days (before today) are stored; a stored day is never recomputed.

import * as fs from 'fs';
import * as path from 'path';
import { HISTORY_FILE as FILE } from './paths';
import { DAY } from './constants';
import type { DaySummary, HistoryData } from './types';
const dayKey = (t: number) => new Date(t).toLocaleDateString('sv');
const midnightOf = (t: number) => new Date(new Date(t).setHours(0, 0, 0, 0)).getTime();

function load(file = FILE): HistoryData {
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (d && d.version === 1 && d.days) return d;
  } catch { /* missing or unreadable: start fresh */ }
  return { version: 1, days: {} };
}

function save(data: HistoryData, file = FILE) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file); // atomic replace: a crash never leaves a half-written file
}

/**
 * Store every complete day not stored yet that transcripts still fully cover.
 * analyze: analyzer.analyze. retentionDays: Claude Code's cleanupPeriodDays.
 * Returns { data, added } (added = number of new days).
 */
function update({ analyze, retentionDays = 30, now = Date.now(), file = FILE }: { analyze: (o: any) => any; retentionDays?: number; now?: number; file?: string; }) {
  const data = load(file);
  const today = midnightOf(now);
  // The oldest day may already be partly deleted, so stay one day inside the retention period.
  const back = Math.max(0, Math.min(retentionDays, 60) - 1);
  const missing: string[] = [];
  for (let i = back; i >= 1; i--) {
    const k = dayKey(today - i * DAY + 12 * 3600e3); // noon avoids DST edge cases
    if (!data.days[k]) missing.push(k);
  }
  if (!missing.length) return { data, added: 0 };
  const startMs = midnightOf(Date.parse(missing[0] + 'T12:00:00'));
  const R = analyze({ days: (today - startMs) / DAY, offsetDays: (now - today) / DAY, lite: true, projectFilter: '' });
  for (const k of missing) data.days[k] = (R.lite && R.lite[k]) || {}; // {} = a day without usage
  save(data, file);
  return { data, added: missing.length };
}

/** Sum summaries into one object with the same shape (so report.metricFor can read it). */
function merge(list: (Partial<DaySummary>&{ model?: Record<string, number>; })[]): DaySummary {
  const out: DaySummary = { total: 0, requests: 0, cacheReadByCtx: { long: 0 }, drivers: {}, baseline: { sum: 0, n: 0 }, bigCost: 0, routine: { bigCost: 0 }, autoCompacts: 0 };
  for (const x of list) {
    out.total += x.total || 0; out.requests += x.requests || 0; out.autoCompacts += x.autoCompacts || 0;
    out.cacheReadByCtx.long += (x.cacheReadByCtx && x.cacheReadByCtx.long) || 0;
    out.baseline.sum += (x.baseline && x.baseline.sum) || 0; out.baseline.n += (x.baseline && x.baseline.n) || 0;
    // Older stored days kept Opus/Fable costs under `model`.
    out.bigCost += x.bigCost != null ? x.bigCost : ((x.model && x.model.opus) || 0) + ((x.model && x.model.fable) || 0);
    out.routine.bigCost += (x.routine && x.routine.bigCost) || 0;
    for (const [id, v] of Object.entries(x.drivers || ({} as Record<string, { cost: number }>))) (out.drivers[id] ||= { cost: 0 }).cost += v.cost || 0;
  }
  return out;
}

/** Does a stored project folder belong to the current scope? Same rule as analyzer.projectFiles. */
const inScope = (proj: string, projectFilter: string, alias: string) => !projectFilter || proj.includes(projectFilter) || (!!alias && proj.endsWith(alias));

/** Merged summary of the days in [fromMs, toMs) for the scope; null when no stored day falls inside. */
function range(data: HistoryData, fromMs: number, toMs: number, projectFilter = '', alias = '') {
  const list: DaySummary[] = []; let any = false;
  for (const [k, projects] of Object.entries(data.days)) {
    const t = Date.parse(k + 'T12:00:00');
    if (t < fromMs || t >= toMs) continue;
    any = true;
    for (const [proj, x] of Object.entries(projects)) if (inScope(proj, projectFilter, alias)) list.push(x);
  }
  return any ? merge(list) : null;
}

/** Weekly totals (weeks start on Monday) for the last `weeks` complete-or-current weeks that have stored days. */
function weekly(data: HistoryData, { weeks = 26, projectFilter = '', alias = '', now = Date.now() }: { weeks?: number; projectFilter?: string; alias?: string; now?: number; } = {}) {
  const byWeek = new Map();
  for (const [k, projects] of Object.entries(data.days)) {
    const d = new Date(k + 'T12:00:00');
    const mon = new Date(d); mon.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const wk = dayKey(mon.getTime());
    let sum = 0;
    for (const [proj, x] of Object.entries(projects)) if (inScope(proj, projectFilter, alias)) sum += x.total || 0;
    const w = byWeek.get(wk) || { week: wk, at: mon.getTime(), total: 0, days: 0 };
    w.total += sum; w.days++;
    byWeek.set(wk, w);
  }
  const minAt = now - weeks * 7 * DAY;
  return [...byWeek.values()].filter((w) => w.at >= minAt).sort((a, b) => a.at - b.at);
}

export { load, save, update, merge, range, weekly, FILE };
