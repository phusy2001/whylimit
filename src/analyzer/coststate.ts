// Claude Code's own running cost per session (`cost-state` records in the transcripts), used as a cross-check
// of WhyLimit's numbers, as a source of prices for models the price table lacks, and to notice models whose price
// Claude Code itself does not know. A session's last record is its total (the cost only grows within a session).

import { weigh } from './pricing';
import type { CostState, Reconcile, TokenSplit } from '../types';

const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : 0);

/** The cost-state of one parsed record, or null when it has no usable session. Every field is optional. */
function toCostState(d: any): CostState | null {
  if (!d || typeof d.sessionId !== 'string') return null;
  const models: CostState['models'] = {};
  const mu = d.modelUsage && typeof d.modelUsage === 'object' ? d.modelUsage : {};
  for (const [model, e] of Object.entries<any>(mu)) {
    if (!e || typeof e !== 'object') continue;
    const w5 = num(e.cacheCreationEphemeral5mInputTokens), w1 = num(e.cacheCreationEphemeral1hInputTokens);
    // No 5-minute/1-hour split: all cache writes count as 5-minute.
    models[model] = { in: num(e.inputTokens), out: num(e.outputTokens), cr: num(e.cacheReadInputTokens), cw5: w5 + w1 ? w5 : num(e.cacheCreationInputTokens), cw1h: w1, cost: num(e.costUSD) };
  }
  return { session: d.sessionId, cost: num(d.totalCostUSD), unknownCost: d.hasUnknownModelCost === true, models };
}

/** The records of one session reduce to its largest (= last) one. */
const keepLast = (into: Map<string, CostState>, st: CostState) => { const o = into.get(st.session); if (!o || st.cost >= o.cost) into.set(st.session, st); };

const gap = (ours: number, theirs: number) => (theirs > 0 ? Math.abs(theirs - ours) / theirs : 0);
const ZERO: TokenSplit = { in: 0, out: 0, cr: 0, cw5: 0, cw1h: 0 };

/**
 * Compares our figures with Claude Code's over the sessions that have a cost-state and lie wholly inside the window
 * (`ours`: per session and model the weighted tokens and cost WhyLimit computed). Null when no session qualifies.
 */
function reconcile(states: Map<string, CostState>, ours: Map<string, { partial: boolean; models: Record<string, { w: number; cost: number }> }>): Reconcile | null {
  let sessions = 0, theirCost = 0, ourCost = 0, theirW = 0, ourW = 0;
  const byModel: Record<string, { cost: number; ours: number }> = {};
  for (const [sid, st] of states) {
    const o = ours.get(sid);
    if (!o || o.partial || !(st.cost > 0)) continue;
    sessions++;
    for (const m of new Set([...Object.keys(st.models), ...Object.keys(o.models)])) {
      const t = st.models[m] || { ...ZERO, cost: 0 }, mine = o.models[m] || { w: 0, cost: 0 };
      theirCost += t.cost; ourCost += mine.cost; theirW += weigh(t); ourW += mine.w;
      const b = (byModel[m] ||= { cost: 0, ours: 0 }); b.cost += t.cost; b.ours += mine.cost;
    }
  }
  if (!sessions) return null;
  const worst = Object.entries(byModel).map(([m, b]): [string, number] => [m, Math.abs(b.cost - b.ours)]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return { sessions, theirCost, ourCost, tokenGap: gap(ourW, theirW), costGap: gap(ourCost, theirCost), worst };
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

export { toCostState, keepLast, reconcile, unknownCost };
