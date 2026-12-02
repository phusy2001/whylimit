// Claude Code's own running cost per session (`cost-state` records in the transcripts), used as a cross-check
// of WhyLimit's numbers, as a source of prices for models the price table lacks, and to notice models whose price
// Claude Code itself does not know. A session's last record is its total (the cost only grows within a session).

import { weigh, tokenCost } from './pricing';
import type { CostState, Reconcile } from '../types';

const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : 0);
/** The cost-state of one parsed record, or null when it has no usable session. Every field is optional. */
function toCostState(d: any): CostState | null {
  if (!d || typeof d.sessionId !== 'string') return null;
  const models: CostState['models'] = {};
  const mu = d.modelUsage && typeof d.modelUsage === 'object' ? d.modelUsage : {};
  for (const [model, e] of Object.entries<any>(mu)) {
    if (!e || typeof e !== 'object') continue;
    const w5 = num(e.cacheCreationEphemeral5mInputTokens), w1 = num(e.cacheCreationEphemeral1hInputTokens);
    // No 5-minute/1-hour split: all cache writes count as 5-minute, and the row says so (our side is then weighed the same way).
    const noSplit = !(w5 + w1);
    const web = num(e.webSearchRequests);
    models[model] = { in: num(e.inputTokens), out: num(e.outputTokens), cr: num(e.cacheReadInputTokens), cw5: noSplit ? num(e.cacheCreationInputTokens) : w5, cw1h: w1, cost: num(e.costUSD), ...(noSplit && { noSplit }), ...(web > 0 && { web }) };
  }
  return { session: d.sessionId, cost: num(d.totalCostUSD), unknownCost: d.hasUnknownModelCost === true, models };
}

const hasModels = (s: CostState) => Object.keys(s.models).length > 0;
/**
 * The records of one session reduce to its largest (= last) one. When that one lists no models, the latest earlier
 * record that does is remembered in `prior`, and `settle` falls back to it.
 */
function keepLast(into: Map<string, CostState>, st: CostState) {
  const o = into.get(st.session);
  if (!o) { into.set(st.session, st); return; }
  const best = (a?: CostState, b?: CostState) => (a && b ? (b.cost >= a.cost ? b : a) : a || b);
  if (st.cost >= o.cost) {
    if (hasModels(st)) into.set(st.session, st);
    else { const prior = best(hasModels(o) ? o : o.prior, st.prior); into.set(st.session, prior ? { ...st, prior } : st); }
  } else if (!hasModels(o) && hasModels(st)) into.set(st.session, { ...o, prior: best(o.prior, st) });
}

/** One usable record per session: the last, or for a last one without models the latest earlier one with models; sessions with none are left out. */
function settle(states: Iterable<CostState>): Map<string, CostState> {
  const out = new Map<string, CostState>();
  for (const st of states) {
    if (hasModels(st)) out.set(st.session, st);
    else if (st.prior) out.set(st.session, { ...st.prior, ...(st.running && { running: true }) });
  }
  return out;
}

const gap = (ours: number, theirs: number) => (theirs > 0 ? Math.abs(theirs - ours) / theirs : 0);

/**
 * Compares our figures with Claude Code's over the sessions that have a cost-state, lie wholly inside the window and
 * are finished (`ours`: per session and model the weighted tokens and cost WhyLimit computed). Only models both sides
 * have are compared; the ones only Claude Code counted (its background calls, e.g. titles) are listed in `onlyTheirs`.
 * Null when no session qualifies.
 */
function reconcile(states: Map<string, CostState>, ours: Map<string, { partial: boolean; models: Record<string, { w: number; wc: number; cost: number }> }>): Reconcile | null {
  let sessions = 0, theirCost = 0, ourCost = 0, theirW = 0, ourW = 0, lone = 0;
  const loneModels: Record<string, number> = {};
  const byModel: Record<string, { cost: number; ours: number }> = {};
  for (const [sid, st] of states) {
    const o = ours.get(sid);
    if (!o || o.partial || st.running || !(st.cost > 0)) continue;
    sessions++;
    for (const [m, t] of Object.entries(st.models)) {
      const mine = o.models[m];
      if (!mine) { const c = tokenCost(t); lone += c; loneModels[m] = (loneModels[m] || 0) + c; continue; }
      const c = tokenCost(t);
      theirCost += c; ourCost += mine.cost; theirW += weigh(t); ourW += t.noSplit ? mine.wc : mine.w;
      const b = (byModel[m] ||= { cost: 0, ours: 0 }); b.cost += c; b.ours += mine.cost;
    }
  }
  if (!sessions) return null;
  const worst = Object.entries(byModel).map(([m, b]): [string, number] => [m, Math.abs(b.cost - b.ours)]).filter((x) => x[1] > 1e-9).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return {
    sessions, theirCost, ourCost, tokenGap: gap(ourW, theirW), costGap: gap(ourCost, theirCost), worst,
    onlyTheirs: { models: Object.keys(loneModels).sort((a, b) => loneModels[b] - loneModels[a] || (a < b ? -1 : 1)), cost: lone },
  };
}

/** Models (from sessions in scope) whose price Claude Code could not find: the ones with tokens but no cost. */
function unknownCost(states: Iterable<CostState>, inScope: (sid: string) => boolean) {
  let sessions = 0; const models = new Set<string>();
  for (const st of states) {
    if (!st.unknownCost || !inScope(st.session)) continue;
    sessions++;
    for (const [m, u] of Object.entries(st.models)) if (!u.cost && weigh(u) > 0) models.add(m);
  }
  return { sessions, models: [...models].sort() };
}

export { toCostState, keepLast, settle, reconcile, unknownCost };
