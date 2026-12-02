// analyze({days, offsetDays, projectFilter, routineSkills}): the whole report data for a window.
// Window = [now-(offset+days)d, now-offset d]. Fractional days are fine.
// Steps per transcript: requests.ts prices every request (bottom-up), attribution.ts says who put the
// context there (top-down); this file sets up the totals, runs both and adds the summary figures.

import * as fs from 'fs';
import { DAY } from '../constants';
import { tiers, setDerived } from './pricing';
import { keepLast, settle, reconcile, unknownCost } from './coststate';
import { limitsFor } from './limits';
import { ROUTINE_SKILLS } from './classify';
import { loadFile, MAX_DAYS } from './parse';
import { projectFiles, projectOf } from './roots';
import { makeSink, costRequests, sessOf } from './requests';
import { attributeGrowth } from './attribution';
import type { AnalysisResult, CostState, RunState, TranscriptFile } from '../types';
/** The totals object every step adds to. */
function newResult({ days, offsetDays, projectFilter, keepTimes, lite }: { days: number; offsetDays: number; projectFilter: string; keepTimes: boolean; lite: boolean }): AnalysisResult {
  return {
    days, offsetDays, projectFilter, sessions: 0, requests: 0, total: 0,
    tokenType: {}, model: {}, agent: {}, skill: {}, mcp: {}, session: {}, project: {}, day: {}, hour: {},
    ctx: limitsFor(null), modelCost: {}, cacheReadByCtx: {}, drivers: {}, format: { files: 0, assistant: 0, usable: 0, version: '', unknownKeys: {}, nonStandardSpeed: 0 }, baseline: { sum: 0, n: 0 }, compactions: 0,
    autoCompact: { n: 0, preSum: 0 }, // compactions Claude had to do itself because the chat got too long
    longCtxSaving: 0, thinking: 0, priceFallback: { cost: 0, share: 0, models: [] }, priceDerived: { cost: 0, models: [] }, reconcile: null, unknownCost: { sessions: 0, models: [] },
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
}

function analyze({ days = 7, offsetDays = 0, projectFilter = '', routineSkills = ROUTINE_SKILLS, keepTimes = false, lite = false }: { days?: number; offsetDays?: number; projectFilter?: string; routineSkills?: string[]; keepTimes?: boolean; lite?: boolean } = {}): AnalysisResult {
  const now = Date.now();
  const since = now - (offsetDays + days) * DAY;
  const until = now - offsetDays * DAY;
  const tier = tiers();
  const R = newResult({ days, offsetDays, projectFilter, keepTimes, lite });
  const S: RunState = { R, since, until, seen: new Set<string>(), limCache: {}, routine: new Set(routineSkills), tier, refP: tier.ref && tier.ref.price, bigByLabel: {}, srcCost: { fallback: {}, derived: {} }, sess: new Map() };
  let latestT = 0;

  // Read every transcript first: Claude Code's cost-state in them sets the prices of models the table lacks,
  // and all prices must be known before the first request is costed (so the result never depends on file order).
  // Those prices come from every transcript the loader keeps (the last MAX_DAYS days), not just the window's, so the
  // current period, the previous one and the quota's 14 days price a model alike.
  const loaded: { f: string; F: TranscriptFile }[] = [];
  const states: Map<string, CostState> = new Map();
  const forPrices: Map<string, CostState> = new Map();
  const priceSince = now - MAX_DAYS * DAY;
  for (const f of projectFiles(projectFilter)) {
    let st; try { st = fs.statSync(f); } catch { continue; }
    const inWindow = st.mtimeMs >= since;
    if (!inWindow && st.mtimeMs < priceSince) continue;
    const F = loadFile(f, st.mtimeMs);
    for (const c of F.costStates) keepLast(forPrices, c);
    if (!inWindow) continue;
    loaded.push({ f, F });
    for (const c of F.costStates) keepLast(states, c);
    const fm = R.format;
    fm.files++; fm.assistant += F.fmt.assistant; fm.usable += F.fmt.usable; fm.nonStandardSpeed += F.fmt.fast;
    if (F.fmt.version.localeCompare(fm.version, undefined, { numeric: true }) > 0) fm.version = F.fmt.version;
    for (const [k, n] of Object.entries(F.fmt.keys)) fm.unknownKeys[k] = (fm.unknownKeys[k] || 0) + n;
    // Replies older than the load limit are missing: those sessions cannot be compared with Claude Code's totals.
    if (F.dropped) for (const sid of new Set([...F.costStates.map((c) => c.session), ...F.reqs.map((r) => r.session)])) if (sid) sessOf(S, sid).partial = true;
  }
  const usable = settle(states.values());
  setDerived([...settle(forPrices.values()).values()]);

  for (const { f, F } of loaded) {
    const sink = makeSink(R, R.lite ? projectOf(f) : '');
    const totalBefore = R.total;
    const main = costRequests(S, F, f, sink.L8);
    const spent = R.total - totalBefore;
    if (spent > 0) { const p = projectOf(f); R.project[p] = (R.project[p] || 0) + spent; }
    if (!main.length) continue;

    if (F.baseline && main[0].r.t > latestT) {
      latestT = main[0].r.t;
      R.latestBaseline = { parts: F.baseline, tokens: main[0].ctx, t: main[0].r.t, title: F.title };
    }

    attributeGrowth({ R, F, main, since, until, sink });
  }
  for (const si of Object.values(R.sessionInfo)) {
    si.jumps = si.jumps.sort((a, b) => b.delta - a.delta).slice(0, 6).sort((a, b) => a.turn - b.turn);
  }
  R.repeats.sort((a, b) => b.tokens - a.tokens);
  const bySource = (o: Record<string, number>) => ({ cost: Object.values(o).reduce((a, b) => a + b, 0), models: Object.keys(o).sort((a, b) => o[b] - o[a]) });
  const fb = bySource(S.srcCost.fallback);
  R.priceFallback = { ...fb, share: R.total > 0 ? fb.cost / R.total : 0 };
  R.priceDerived = bySource(S.srcCost.derived);
  R.reconcile = reconcile(usable, S.sess);
  R.unknownCost = unknownCost(usable.values(), (sid) => Object.keys(S.sess.get(sid)?.models || {}).length > 0);
  R.sessions = Object.keys(R.sessionInfo).length;
  // Labels in the UI use the thresholds of the model that cost the most in this period.
  const top = Object.entries(R.modelCost).sort((a, b) => b[1] - a[1])[0];
  R.ctx = limitsFor(top ? top[0] : null);
  // Which model is the lighter reference, which expensive ones were used, and how much pricier they really were.
  R.tier = {
    ref: tier.ref ? tier.ref.label : null,
    big: Object.entries(S.bigByLabel).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => k),
    ratio: R.bigRefCost > 0 ? R.bigCost / R.bigRefCost : 0,
  };
  return R;
}

export { analyze };
