// Bottom-up view: prices every request in the window and adds it to the totals (by token type,
// model, agent, skill, day, hour, session), the routine/expensive-model measures and the daily summaries.

import * as path from 'path';
import { add, ctxOf, day, hourKey } from './util';
import { priceOf, parts, family, modelLabel, weigh, splitOf, collapse } from './pricing';
import { limitsFor, bucketOf } from './limits';
import { isSimpleSession } from './classify';
import type { AnalysisResult, DaySummary, MainReq, RunState, Sink, TranscriptFile } from '../types';
/** Empty per-day summary: exactly the fields report.metricFor reads, so summaries can stand in for a full analysis. */
const liteNew = (): DaySummary => ({ total: 0, requests: 0, cacheReadByCtx: { long: 0 }, drivers: {}, baseline: { sum: 0, n: 0 }, bigCost: 0, routine: { bigCost: 0 }, autoCompacts: 0 });

/** Per-file helpers: L8(t) = the day/project summary for the daily history; drv = one place for every top-down cost. */
function makeSink(R: AnalysisResult, proj: string): Sink {
  const L8 = (t: number) => { const d = ((R.lite as NonNullable<typeof R.lite>)[day(t)] ||= {}); return (d[proj] ||= liteNew()); };
  const drv = (id: string, tok: number, cost: number, carry: number, t: number) => {
    const o = (R.drivers[id] ||= { cost: 0, tokens: 0, events: 0, carry: 0 });
    o.cost += cost; o.tokens += tok; o.events++; o.carry += carry;
    if (R.lite) { const x = L8(t); (x.drivers[id] ||= { cost: 0 }).cost += cost; }
  };
  return { L8, drv };
}

/** The run's record of one session, for the comparison with Claude Code's cost-state. */
const sessOf = (S: RunState, sid: string) => { let o = S.sess.get(sid); if (!o) S.sess.set(sid, (o = { partial: false, models: {} })); return o; };

/**
 * Prices the requests of one transcript that fall in the window and adds them to R.
 * `S` = the run's shared state { R, since, until, seen, limCache, routine, tier, refP, bigByLabel }.
 * Returns the main-thread requests, for the top-down step.
 */
function costRequests(S: RunState, F: TranscriptFile, f: string, L8: Sink['L8']): MainReq[] {
  const { R, since, until, seen, limCache, routine, tier, refP, bigByLabel } = S;
  const main: MainReq[] = [];
  const simple = isSimpleSession(F);
  for (const r of F.reqs) {
    if (r.t < since || r.t > until) { if (r.session) sessOf(S, r.session).partial = true; continue; } // part of that session is outside the window
    const key = r.session + '|' + r.t + '|' + (r.usage.output_tokens || 0) + '|' + ctxOf(r.usage);
    if (seen.has(key)) continue; seen.add(key);
    const P = priceOf(r.model); const p = parts(r.usage, P);
    const c = p.in + p.cw + p.cr + p.out; if (!c) continue;
    if (P.source !== 'table') add(S.srcCost[P.source], r.model || 'unknown', c);
    if (r.session) { const m = (sessOf(S, r.session).models[r.model || ''] ||= { w: 0, wc: 0, cost: 0 }); const sp = splitOf(r.usage); m.w += weigh(sp); m.wc += weigh(collapse(sp)); m.cost += c; }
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
      const q = parts(r.usage, refP as NonNullable<typeof refP>); refCost = q.in + q.cw + q.cr + q.out;
      R.bigCost += c; R.bigRefCost += refCost; add(bigByLabel, modelLabel(r.model), c);
    }
    if (isRoutine) {
      R.routine.cost += c;
      if (r.skill) add(R.routine.bySkill, r.skill, c); else R.routine.simpleCost += c;
      if (big) R.routine.bigCost += c;
      if (big) R.routine.saving += Math.max(0, c - refCost);
    }
    const ctx = ctxOf(r.usage);
    const L = (limCache[r.model ?? ''] ||= limitsFor(r.model));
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
  return main;
}

export { makeSink, costRequests, sessOf };
