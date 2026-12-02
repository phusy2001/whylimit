// Conversation-length thresholds per model, and learning the auto-compaction point from history.

// They flag COST (every turn re-reads the whole chat), so a bigger context window never raises them.
// Per model, in order: the user's setting (whylimit.contextWarnK / contextAlertK, 0 = auto)
// → lowered automatically when Claude auto-compacts early on that model (learned from history)
// → the 100k / 150k defaults. No model table to maintain.
import * as fs from 'fs';
import { DAY } from '../constants';
import { projectFiles } from './roots';
import { loadFile } from './parse';
import type { CompactStats, Limits } from '../types';
const DEFAULT_LIM = { warn: 100e3, alert: 150e3 };
const manualLim: { warn: number; alert: number; } = { warn: 0, alert: 0 };
let learnedFull: Record<string, CompactStats> = {}; // model -> { at (median), min, max, n } of Claude's auto-compaction points (tokens)
function setContextLimits(warnK: unknown, alertK: unknown) {
  manualLim.warn = Number(warnK) > 0 ? Number(warnK) * 1000 : 0;
  manualLim.alert = Number(alertK) > 0 ? Number(alertK) * 1000 : 0;
}
function setLearnedLimits(map: Record<string, number | CompactStats>| null | undefined) {
  learnedFull = {};
  for (const [m, v] of Object.entries(map || {})) learnedFull[m] = typeof v === 'number' ? { at: v, min: v, max: v, n: 1 } : v;
}
/**
 * Thresholds for one model: { warn, alert, source: 'manual' | 'learned' | 'default', fullK, minK, maxK }.
 * fullK = median auto-compaction point; minK–maxK = the range seen. All 0 when never auto-compacted.
 */
function limitsFor(model: string | null | undefined): Limits {
  const L = (model && learnedFull[model]) || null;
  const full = L ? L.at : 0;
  const k = (v: number | null | undefined) => (v ? Math.round(v / 1000) : 0);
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
  const pts: Record<string, number[]> = {};
  for (const f of projectFiles('')) {
    let st; try { st = fs.statSync(f); } catch { continue; }
    if (st.mtimeMs < since) continue;
    const F = loadFile(f, st.mtimeMs);
    if (!F.compacts.length) continue;
    const main = F.reqs.filter((r) => !r.side && r.model && !r.model.startsWith('<'));
    for (const c of F.compacts) {
      if (c.trigger !== 'auto' || !c.pre || c.t < since) continue;
      let model: string | null | undefined = null;
      for (const r of main) { if (r.t > c.t) break; model = r.model; }
      if (model) (pts[model] ||= []).push(c.pre);
    }
  }
  const out: Record<string, CompactStats> = {};
  for (const [m, v] of Object.entries(pts)) {
    v.sort((a, b) => a - b);
    out[m] = { at: v[Math.floor(v.length / 2)], min: v[0], max: v[v.length - 1], n: v.length };
  }
  return out;
}
const SOFT_CTX = DEFAULT_LIM.warn; // kept for export compatibility
/** Context-length bucket for re-read cost; 'long' is at or above the model's alert threshold. */
const bucketOf = (ctx: number, L: { warn: number; alert: number; }) => (ctx >= L.alert ? 'long' : ctx >= L.warn ? 'high' : ctx >= L.warn / 2 ? 'mid' : 'short');

export { setContextLimits, setLearnedLimits, limitsFor, learnCompactPoints, bucketOf, SOFT_CTX };
