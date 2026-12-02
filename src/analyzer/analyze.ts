// analyze({days, offsetDays, projectFilter, routineSkills}): the whole report data for a window.
// Window = [now-(offset+days)d, now-offset d]. Fractional days are fine.
// Steps per transcript: requests.ts prices every request (bottom-up), attribution.ts says who put the
// context there (top-down); this file sets up the totals, runs both and adds the summary figures.

import * as fs from 'fs';
import { DAY } from '../constants';
import { tiers } from './pricing';
import { limitsFor } from './limits';
import { ROUTINE_SKILLS } from './classify';
import { loadFile } from './parse';
import { projectFiles, projectOf } from './roots';
import { makeSink, costRequests } from './requests';
import { attributeGrowth } from './attribution';
import type { AnalysisResult, RunState } from '../types';
/** The totals object every step adds to. */
function newResult({ days, offsetDays, projectFilter, keepTimes, lite }: { days: number; offsetDays: number; projectFilter: string; keepTimes: boolean; lite: boolean }): AnalysisResult {
  return {
    days, offsetDays, projectFilter, sessions: 0, requests: 0, total: 0,
    tokenType: {}, model: {}, agent: {}, skill: {}, mcp: {}, session: {}, project: {}, day: {}, hour: {},
    ctx: limitsFor(null), modelCost: {}, cacheReadByCtx: {}, drivers: {}, format: { files: 0, assistant: 0, usable: 0 }, baseline: { sum: 0, n: 0 }, compactions: 0,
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
}

function analyze({ days = 7, offsetDays = 0, projectFilter = '', routineSkills = ROUTINE_SKILLS, keepTimes = false, lite = false }: { days?: number; offsetDays?: number; projectFilter?: string; routineSkills?: string[]; keepTimes?: boolean; lite?: boolean } = {}): AnalysisResult {
  const now = Date.now();
  const since = now - (offsetDays + days) * DAY;
  const until = now - offsetDays * DAY;
  const tier = tiers();
  const R = newResult({ days, offsetDays, projectFilter, keepTimes, lite });
  const S: RunState = { R, since, until, seen: new Set<string>(), limCache: {}, routine: new Set(routineSkills), tier, refP: tier.ref && tier.ref.price, bigByLabel: {} };
  let latestT = 0;

  for (const f of projectFiles(projectFilter)) {
    let st; try { st = fs.statSync(f); } catch { continue; }
    if (st.mtimeMs < since) continue;
    const F = loadFile(f, st.mtimeMs);
    R.format.files++; R.format.assistant += F.fmt.assistant; R.format.usable += F.fmt.usable;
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
