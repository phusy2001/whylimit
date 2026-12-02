// Quota estimation (pure functions, no VS Code dependency).
//
// Inputs:
//  - times: [[t, cost], ...] for every request (all projects), from analyze({ keepTimes: true })
//  - calib: calibration points, newest last:
//      { t, kind: 'auto' | 'manual', week: { pct, resetsAt|null } | null, five: { pct, resetsAt } | null }
//    'auto' points come from Claude Code's cached real utilization; 'manual' from /usage typed by the user.
//
// Each point with a known % turns into a budget estimate: cost inside that limit's window up to t,
// divided by the %. Several points give a median budget and a spread (how much they disagree).
// The current % is the latest real % plus usage since then, or usage in the window / budget.
import { HOUR, DAY, WEEK } from './constants';
import type { CachedUtilization, CalibPoint, CostPoint, LiveWindow, PacedWindow, Quota, QuotaWindow, Unseen } from './types';
const FIVE = 5 * HOUR;
const MIN_PCT = 5;      // points below this % are too noisy to estimate a budget from
const MAX_POINTS = 8;   // most recent points used for the budget
// Unseen usage (real % this computer's transcripts do not explain). Only reported when it can be told from noise.
const UNSEEN_MIN_POINTS = 4;   // comparison points needed for the high budget
const UNSEEN_MIN_REAL = 10;    // real % of the latest point must be at least this
const UNSEEN_SHOW_PCT = 5;     // shown only from this many points ...
const UNSEEN_SHOW_SHARE = 0.15; // ... and this share of the real %
const UNSEEN_LOW_SPREAD = 50;  // spread above this: low confidence

/** Prefix sums over request costs so any [a, b) window sums in O(log n). */
function costIndex(times: CostPoint[] | null | undefined) {
  const s = [...(times || [])].sort((a, b) => a[0] - b[0]);
  const ts = s.map((x) => x[0]);
  const pre = [0];
  for (const x of s) pre.push(pre[pre.length - 1] + x[1]);
  const lower = (v: number) => { let lo = 0, hi = ts.length; while (lo < hi) { const m = (lo + hi) >> 1; if (ts[m] < v) lo = m + 1; else hi = m; } return lo; };
  return {
    first: ts.length ? ts[0] : null,
    sum: (a: number, b: number) => (b <= a ? 0 : pre[lower(b)] - pre[lower(a)]),
  };
}

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };

/** p-th percentile (0..1) with linear interpolation. */
const percentile = (v: number[], p: number) => {
  const s = [...v].sort((a, b) => a - b);
  if (!s.length) return 0;
  const i = p * (s.length - 1), lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
};

/**
 * Real % at the latest point that local usage does not explain. Each point's budget estimate is local cost / real %,
 * and unseen usage only lowers it, so the local-only budget is toward the high end: use the 75th percentile.
 */
function unseenFrom(points: { t: number; pct: number; resetsAt?: number | null }[], est: number[], spread: number | null, idx: ReturnType<typeof costIndex>, windowOf: (p: any) => [number, number] | null): Unseen | null {
  const p = points[points.length - 1];
  if (!p || est.length < UNSEEN_MIN_POINTS || p.pct < UNSEEN_MIN_REAL) return null;
  const w = windowOf(p);
  if (!w || idx.first == null || idx.first > w[0] + HOUR) return null; // history doesn't cover the window
  const used = idx.sum(w[0], w[1]);
  if (!(used > 0)) return null;
  const high = percentile(est, 0.75);
  const pct = Math.max(0, p.pct - (100 * used) / high);
  return { pct, share: pct / p.pct, n: est.length, low: spread != null && spread > UNSEEN_LOW_SPREAD };
}

/**
 * Budget for one limit from calibration points.
 * windowOf(point) returns [start, end] of the limit window that the point's % refers to.
 */
function budgetFrom(points: { t: number; pct: number; resetsAt?: number | null }[], idx: ReturnType<typeof costIndex>, windowOf: (p: any) => [number, number] | null) {
  const est = [];
  for (const p of points.slice(-MAX_POINTS * 3)) {
    const w = windowOf(p);
    if (!w || p.pct < MIN_PCT) continue;
    if (idx.first == null || idx.first > w[0] + HOUR) continue; // history doesn't cover the window
    const used = idx.sum(w[0], w[1]);
    if (used > 0) est.push(used / (p.pct / 100));
  }
  const last = est.slice(-MAX_POINTS);
  if (!last.length) return null;
  const b = median(last);
  const spread = last.length >= 3 ? (100 * (Math.max(...last) - Math.min(...last))) / 2 / b : null;
  return { budget: b, n: last.length, spread, unseen: unseenFrom(points, last, spread, idx, windowOf) };
}

/**
 * {
 *   five: { realPct, fetchedAt, resetsAt, livePct, estimated, budget, n, spread } | null,
 *   week: { realPct, fetchedAt, resetsAt, livePct, estimated, budget, n, spread, todayPct, safePct, daysLeft } | null,
 *   lastCalibration, source: 'auto' | 'manual' | null
 * }
 * livePct = best estimate of the % used right now. `estimated` = livePct includes usage after the last real figure.
 */
function estimateQuota({ times, calib = [], now = Date.now(), midnight }: { times: CostPoint[] | null; calib?: CalibPoint[]; now?: number; midnight?: number }): Quota {
  const idx = costIndex(times);
  const pts = [...calib].sort((a, b) => a.t - b.t);
  const weekPts = pts.flatMap((p) => p.week ? [{ t: p.t, pct: p.week.pct, resetsAt: p.week.resetsAt, kind: p.kind }] : []);
  const fivePts = pts.flatMap((p) => p.five && p.five.resetsAt ? [{ t: p.t, pct: p.five.pct, resetsAt: p.five.resetsAt }] : []);

  // Fixed window ending at the reset time when known; otherwise a rolling 7 days (manual points).
  const wb = budgetFrom(weekPts, idx, (p) => [p.resetsAt ? p.resetsAt - WEEK : p.t - WEEK, p.t]);
  const fb = budgetFrom(fivePts, idx, (p) => [p.resetsAt - FIVE, p.t]);

  const live = (last: { t: number; pct: number; resetsAt?: number | null } | undefined, period: number, b: ReturnType<typeof budgetFrom>): QuotaWindow | null => {
    if (!last) return null;
    const fetchedAt = last.t;
    let start, realPct = null, resetsAt = last.resetsAt || null;
    if (resetsAt && now >= resetsAt) {
      // The window reset after the last real figure: count from the reset.
      while (now >= resetsAt + period) resetsAt += period;
      start = resetsAt; resetsAt += period;
      return { realPct, fetchedAt, resetsAt, livePct: b ? (100 * idx.sum(start, now)) / b.budget : null, estimated: true, ...(b || {}), unseen: null };
    }
    realPct = last.pct;
    if (!resetsAt) { // manual point: rolling window
      return { realPct, fetchedAt, resetsAt, livePct: b ? (100 * idx.sum(now - period, now)) / b.budget : realPct, estimated: !!b, ...(b || {}) };
    }
    const since = b ? (100 * idx.sum(last.t, now)) / b.budget : 0;
    return { realPct, fetchedAt, resetsAt, livePct: realPct + since, estimated: since >= 0.5, ...(b || {}) };
  };

  const five = live(fivePts[fivePts.length - 1], FIVE, fb);
  const week = live(weekPts[weekPts.length - 1], WEEK, wb);
  if (week && wb) {
    const md = midnight != null ? midnight : new Date(new Date(now).setHours(0, 0, 0, 0)).getTime();
    week.todayPct = (100 * idx.sum(md, now)) / wb.budget;
    week.safePct = 100 / 7;
    const perDay = (100 * idx.sum(now - WEEK, now)) / wb.budget / 7;
    const live = week.livePct ?? 0;
    week.daysLeft = live >= 100 ? 0 : perDay > 0 ? (100 - live) / perDay : null;
  }
  const lastPt = pts[pts.length - 1] || null;
  return { five, week, lastCalibration: lastPt ? lastPt.t : null, source: lastPt ? lastPt.kind : null };
}

/** Add an automatic point from Claude Code's cached utilization, if it is new. Returns the new list or null. */
function ingestAuto(calib: CalibPoint[], util: CachedUtilization | null, now = Date.now()) {
  if (!util || !util.fetchedAt) return null;
  if (calib.some((p) => p.kind === 'auto' && p.t === util.fetchedAt)) return null;
  const next = [...calib, { t: util.fetchedAt, kind: 'auto', week: util.week || null, five: util.five || null }];
  return prune(next, now);
}

/** Keep the last 30 days, at most 200 points. */
function prune(calib: CalibPoint[], now = Date.now()) {
  return calib.filter((p) => now - p.t < 30 * DAY).sort((a, b) => a.t - b.t).slice(-200);
}

/** The unseen usage of a window when it is big enough to show (>= 5 points and >= 15% of the real figure), else null. */
const shownUnseen = (w: QuotaWindow | null | undefined): Unseen | null => {
  const u = w && w.unseen;
  return u && u.pct >= UNSEEN_SHOW_PCT && u.share >= UNSEEN_SHOW_SHARE ? u : null;
};

/** A window whose live % is known. */
const isLive = (w: QuotaWindow | null | undefined): w is LiveWindow => !!w && w.livePct != null;
/** A live window that also has today's use and the daily pace (the weekly limit, once a budget is known). */
const isPaced = (w: QuotaWindow | null | undefined): w is PacedWindow => isLive(w) && w.todayPct != null && w.safePct != null;

export { shownUnseen, isLive, isPaced, estimateQuota, ingestAuto, prune, costIndex, FIVE, WEEK };
