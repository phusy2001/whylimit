// Turns raw analyzer numbers into a language-neutral, human-level report.
// All user-facing text lives in i18n/; this file only emits ids + numbers.

// [warn, bad] thresholds, in % (baseline: k tokens)
import { DAY, RANK } from './constants';
import type { ActionItem, AnalysisResult, BaselineView, Chart, CostPoint, FiveBlocks, Level, Metric, MetricId, MetricOf, MetricSource as Src, ProjectMove, Quota, Report, Spike } from './types';
const LIMITS: Record<MetricId, [number, number]> = {
  longCtx: [15, 30], baseline: [30, 60], bigModel: [30, 60], subagents: [20, 40], output: [20, 35],
};
const level = (v: number, [warn, bad]: [number, number]): Level => (v >= bad ? 'bad' : v >= warn ? 'warn' : 'ok');

const SNIPPETS: Record<string, string> = {
  bash: 'When running shell commands that may print a lot, limit the output (e.g. `| head -50`, `| tail -50`, or `| grep`) instead of printing everything.',
  read: 'Prefer Grep to locate code first, then Read only the needed line range (offset/limit). Do not re-read files already read in this conversation unless they changed.',
  assistant: 'Keep responses concise: no long preambles or recaps, and do not repeat code or file contents that are already in the conversation.',
};
/**
 * Text to paste into Claude's input box: Claude saves the rule itself (user-level, so it applies to
 * every project). The trailing marker lets WhyLimit recognise the rule exactly (see RULE_MARKER).
 */
const RULE_MARKER = (id: string) => `<!-- whylimit:${id} -->`;
const askToSave = (rule: string, id: string) => `Add this rule to my personal ~/.claude/CLAUDE.md (create it if missing, keep existing content, skip if an equivalent rule is already there). Keep the HTML comment at the end of the line exactly as written:\n\n- ${rule} ${RULE_MARKER(id)}`;

const driverTotal = (R: Src) => Object.values(R.drivers).reduce((s, v) => s + v.cost, 0) || 1;
const driverShare = (R: Src, id: string) => (100 * ((R.drivers[id] && R.drivers[id].cost) || 0)) / driverTotal(R);
const pctOf = (R: Src, v: number | undefined) => (100 * (v || 0)) / (R.total || 1);

/** The number an action is meant to lower; used for before/after tracking. Lower is better. */
function metricFor(a: { id: string; server?: string | null }, R: Src): { kind: 'pct' | 'k'; v: number } | null {
  switch (a.id) {
    case 'compact': return { kind: 'pct', v: pctOf(R, R.cacheReadByCtx.long) };
    case 'bash': return { kind: 'pct', v: driverShare(R, 'tool:Bash') };
    case 'read': return { kind: 'pct', v: driverShare(R, 'tool:Read') };
    case 'baseline': return { kind: 'k', v: R.baseline.n ? R.baseline.sum / R.baseline.n / 1000 : 0 };
    case 'mcp': return { kind: 'pct', v: driverShare(R, 'mcp:' + a.server) };
    case 'fresh': return { kind: 'pct', v: driverShare(R, 'post-compact') };
    case 'agent': return { kind: 'pct', v: driverShare(R, 'agent') };
    case 'assistant': return { kind: 'pct', v: driverShare(R, 'assistant') };
    case 'model': return { kind: 'pct', v: pctOf(R, bigOf(R)) };
    case 'routine': return { kind: 'pct', v: pctOf(R, R.routine.bigCost) };
    default: return null;
  }
}

const norm = (s: unknown) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** The MCP server a suggestion is about, if any. */
const actionServer = (a: ActionItem) => (a.id === 'mcp' ? a.server : undefined);
/** Identity of a suggestion: its id, plus the server for MCP ones (`mcp:name`). */
const actionKey = (a: ActionItem) => a.id + (actionServer(a) ? ':' + actionServer(a) : '');

function baselineGroups(B: AnalysisResult['latestBaseline']): BaselineView | null {
  if (!B) return null;
  const totalChars = Object.values(B.parts).reduce((a, b) => a + b, 0) || 1;
  const tok = (c: number) => (c * B.tokens) / totalChars;
  const G: Record<string, { id: string; tokens: number; items: Record<string, number> }> = {};
  const put = (g: string, name: string, chars: number) => {
    const x = (G[g] ||= { id: g, tokens: 0, items: {} });
    x.tokens += tok(chars); if (name) x.items[name] = (x.items[name] || 0) + tok(chars);
  };
  for (const [k, c] of Object.entries(B.parts)) {
    const [kind, ...rest] = k.split(':'); const name = rest.join(':');
    if (kind === 'system') put('system', '', c);
    else if (kind === 'tooldef') put('tools', name, c);
    else if (kind === 'file') put('files', name, c);
    else if (kind === 'skill' || kind === 'skills') put('skills', name || '', c);
    else if (kind === 'mcpInstr' || kind === 'mcpList') put('mcp', name ? norm(name) : '', c);
    else if (kind === 'agents') put('agents', '', c);
    else put('other', '', c);
  }
  const groups = Object.values(G).map((g) => ({
    id: g.id, tokens: g.tokens,
    items: Object.entries(g.items).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, tokens]) => ({ name, tokens })),
  })).sort((a, b) => b.tokens - a.tokens);
  return { tokens: B.tokens, title: B.title, date: new Date(B.t).toLocaleDateString('sv'), groups };
}

/** Cost on expensive models; summaries stored before this field existed hold Opus/Fable costs under `model`. */
const bigOf = (R: Src) => (R.bigCost != null ? R.bigCost : ((R.model && R.model.opus) || 0) + ((R.model && R.model.fable) || 0));
/**
 * Turns an analysis into the language-neutral report. `prev` is the period before, for the trend.
 */
function buildReport(R: AnalysisResult, prev: { total: number; project?: Record<string, number> } | null | undefined, { quota = null }: { quota?: Quota | null } = {}): Report {
  const T = R.total || 1;
  const ctx = R.ctx;
  const pct = (v: number | undefined) => (100 * (v || 0)) / T;

  const lv = (id: MetricId, value: number): Level => level(value, LIMITS[id]);
  const longCtx = pct(R.cacheReadByCtx.long);
  const baseline = R.baseline.n ? R.baseline.sum / R.baseline.n / 1000 : 0;
  const bigModel = pct(bigOf(R));
  const subagents = pct(R.agent.subagents);
  const output = pct(R.tokenType.output);
  const m = {
    longCtx: { id: 'longCtx', value: longCtx, level: lv('longCtx', longCtx) } as MetricOf<'longCtx'>,
    baseline: { id: 'baseline', value: baseline, level: lv('baseline', baseline) } as MetricOf<'baseline'>,
    bigModel: { id: 'bigModel', value: bigModel, level: lv('bigModel', bigModel), ref: R.tier ? R.tier.ref : null, big: (R.tier && R.tier.big) || [], ratio: (R.tier && R.tier.ratio) || 0 } as MetricOf<'bigModel'>,
    subagents: { id: 'subagents', value: subagents, level: lv('subagents', subagents) } as MetricOf<'subagents'>,
    output: { id: 'output', value: output, level: lv('output', output), thinkPct: pct(R.thinking) } as MetricOf<'output'>,
  };
  const metrics: Metric[] = [m.longCtx, m.baseline, m.bigModel, m.subagents, m.output];

  const worst = [...metrics].sort((a, b) => RANK[b.level] - RANK[a.level] || b.value / LIMITS[b.id][1] - a.value / LIMITS[a.id][1])[0];
  const healthy = worst.level === 'ok';
  const savingPct = pct(R.longCtxSaving);

  const topSessions = Object.entries(R.sessionInfo).sort((a, b) => b[1].cost - a[1].cost).slice(0, 10)
    .map(([id, s]) => ({ id, title: s.title, share: pct(s.cost), peakK: Math.round(s.peakCtx / 1000), turns: s.turns, date: new Date(s.last).toLocaleDateString('sv') }));

  const dT = driverTotal(R);
  const drivers = Object.entries(R.drivers).map(([id, v]) => ({
    id, share: (100 * v.cost) / dT, avgK: Math.round(v.tokens / v.events / 1000), events: v.events, carried: Math.round(v.carry / v.events),
  })).sort((a, b) => b.share - a.share);

  const actions: ActionItem[] = [];
  // Every automatic compaction means the chat ran far past the alert threshold before anyone compacted it.
  const auto = R.autoCompact.n ? { n: R.autoCompact.n, preK: Math.round(R.autoCompact.preSum / R.autoCompact.n / 1000) } : null;
  if (m.longCtx.level !== 'ok' || (auto && auto.n >= 2)) actions.push({ id: 'compact', saving: savingPct, auto, warnK: Math.round(ctx.warn / 1000), copy: '/compact' });
  for (const d of drivers.slice(0, 5)) {
    if (d.share < 12) continue;
    if (d.id === 'tool:Bash') actions.push({ id: 'bash', share: d.share, copy: askToSave(SNIPPETS.bash, 'bash') });
    else if (d.id === 'tool:Read') actions.push({ id: 'read', share: d.share, copy: askToSave(SNIPPETS.read, 'read') });
    else if (d.id === 'assistant') actions.push({ id: 'assistant', share: d.share, copy: askToSave(SNIPPETS.assistant, 'assistant') });
    else if (d.id === 'baseline' && m.baseline.level !== 'ok') actions.push({ id: 'baseline', k: Math.round(m.baseline.value), copy: '/mcp' });
    else if (d.id.startsWith('mcp:')) actions.push({ id: 'mcp', server: d.id.slice(4), share: d.share, copy: '/mcp' });
    else if (d.id === 'post-compact') actions.push({ id: 'fresh', share: d.share });
    else if (d.id === 'agent') actions.push({ id: 'agent', share: d.share });
  }
  if (m.bigModel.level !== 'ok') actions.push({ id: 'model', share: m.bigModel.value, ref: m.bigModel.ref, copy: '/model' });
  const routineSaving = pct(R.routine.saving);
  if (routineSaving >= 1) actions.push({ id: 'routine', share: pct(R.routine.bigCost), saving: routineSaving, ref: m.bigModel.ref, big: m.bigModel.big, copy: '/model' });
  const seenA: Set<string> = new Set();
  const uniq = actions.filter((a) => { const k = a.id + (actionServer(a) || ''); return seenA.has(k) ? false : seenA.add(k); });

  let trend = null;
  if (prev && prev.total > 0) trend = { pct: ((R.total - prev.total) / prev.total) * 100, days: R.days, topSession: topSessions[0] || null };

  const movers = projectMoves(R.project, prev && prev.project, T);

  // One day of data is a single bar, so the 1-day view is split by hour instead.
  // `partial` marks the bucket still in progress (today / this hour) so it isn't read as "low".
  const live = !R.offsetDays;
  const chart: Chart = { mode: R.days <= 1 ? 'hour' : 'day', bars: [] };
  if (chart.mode === 'hour') {
    for (let i = 24; i >= 0; i--) { // 25 buckets: the window starts mid-hour 24h ago
      const d = new Date(Date.now() - (R.offsetDays * DAY) - i * 3600e3);
      const k = `${d.toLocaleDateString('sv')} ${String(d.getHours()).padStart(2, '0')}`;
      chart.bars.push({ key: k, at: d.getTime(), hour: d.getHours(), value: R.hour[k] || 0, partial: live && i === 0 });
    }
  } else {
    for (let i = Math.ceil(R.days) - 1; i >= 0; i--) {
      const d = new Date(Date.now() - (R.offsetDays + i) * DAY);
      chart.bars.push({ key: d.toLocaleDateString('sv'), at: d.getTime(), value: R.day[d.toLocaleDateString('sv')] || 0, partial: live && i === 0 });
    }
  }

  // culprits
  const commands = Object.entries(R.commands).map(([key, v]) => ({
    key, share: (100 * v.cost) / dT, calls: v.calls, avgTok: Math.round(v.tokens / v.calls), limitedPct: Math.round((100 * v.limited) / v.calls), example: v.example,
  })).sort((a, b) => b.share - a.share).slice(0, 10);
  const reads = Object.entries(R.reads).map(([file, v]) => ({ file, share: (100 * v.cost) / dT, calls: v.calls, avgTok: Math.round(v.tokens / v.calls) }))
    .sort((a, b) => b.share - a.share).slice(0, 5);
  const repeats = R.repeats.slice(0, 8).map((x) => ({ ...x, title: (R.sessionInfo[x.sid] && R.sessionInfo[x.sid].title) || '' }));
  const routine = {
    share: pct(R.routine.cost), bigShare: pct(R.routine.bigCost), saving: routineSaving, simple: pct(R.routine.simpleCost), ref: m.bigModel.ref, big: m.bigModel.big,
    bySkill: Object.entries(R.routine.bySkill).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ skill: k, share: pct(v) })),
  };

  return {
    empty: !R.requests, days: R.days, ctxK: { warn: Math.round(ctx.warn / 1000), alert: Math.round(ctx.alert / 1000), source: ctx.source, fullK: ctx.fullK },
    headline: { healthy, cause: worst.id, savingPct },
    metrics, actions: uniq.slice(0, 5), topSessions, trend, movers, quota: quota || { five: null, week: null }, chart, drivers,
    sessions: R.sessions, requests: R.requests, baselineK: Math.round(metrics[1].value), compactions: R.compactions, autoCompacts: R.autoCompact.n,
    culprits: { baseline: baselineGroups(R.latestBaseline), commands, reads, repeats, routine },
  };
}

/** Readable name of a project folder: `-Users-me-work-app` becomes `work-app` (the encoding cannot be reversed exactly). */
const projectLabel = (key: string) => key.split('-').filter(Boolean).slice(-2).join('-') || key;

/** The costliest projects with how each moved against the period before. Empty when fewer than two projects have cost. */
function projectMoves(now: Record<string, number> | undefined, before: Record<string, number> | null | undefined, total: number, max = 4): ProjectMove[] {
  const rows = Object.entries(now || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (rows.length < 2) return [];
  return rows.slice(0, max).map(([project, v]) => {
    const was = (before && before[project]) || 0;
    return { project: projectLabel(project), share: (100 * v) / total, pct: was > 0 ? ((v - was) / was) * 100 : null };
  });
}

// A day counts as a spike at this many times the median of the recent active days, and above all of them.
const SPIKE_RATIO = 2.5;
const SPIKE_MIN_DAYS = 5;
/**
 * Is today (so far) far more expensive than usual? Compares today with the median of the other days
 * that had any usage in the last 14, and needs it to beat every one of them, so busy weeks stay quiet.
 * `times` = [timestamp, cost] per request. Returns null when there is too little history.
 */
function detectSpike(times: CostPoint[] | null | undefined, now = Date.now()): Spike | null {
  if (!times || !times.length) return null;
  const key = (t: number) => new Date(t).toLocaleDateString('sv');
  const today = key(now);
  const perDay: Record<string, number> = {};
  for (const [t, c] of times) if (t >= now - 14 * DAY && t <= now) perDay[key(t)] = (perDay[key(t)] || 0) + c;
  const cost = perDay[today] || 0;
  const prior = Object.entries(perDay).filter(([d]) => d !== today).map(([, c]) => c).sort((a, b) => a - b);
  if (!cost || prior.length < SPIKE_MIN_DAYS) return null;
  const median = prior[Math.floor(prior.length / 2)];
  if (!(median > 0) || cost < SPIKE_RATIO * median || cost <= prior[prior.length - 1]) return null;
  return { ratio: cost / median };
}

/**
 * Claude's usage limit runs in 5-hour blocks: a block starts with the first message and
 * resets 5 hours later; the next message after that starts a new block. The real limit is
 * not published, so the current block is compared with the user's own past blocks.
 */
const BLOCK_MS = 5 * 3600e3;
function fiveHourBlocks(times: CostPoint[] | null | undefined, now = Date.now()): FiveBlocks {
  const sorted = [...(times || [])].sort((a, b) => a[0] - b[0]);
  const blocks = [];
  for (const [t, c] of sorted) {
    const b = blocks[blocks.length - 1];
    if (b && t < b.start + BLOCK_MS) b.cost += c;
    else blocks.push({ start: t, cost: c });
  }
  const last = blocks[blocks.length - 1];
  const current = last && now < last.start + BLOCK_MS ? last : null;
  const past = blocks.filter((b) => b !== current).map((b) => b.cost).sort((a, b) => a - b);
  if (past.length < 3) return { current: current && { start: current.start, reset: current.start + BLOCK_MS }, enough: false };
  const typical = past[Math.floor(past.length / 2)];
  const peak = past[past.length - 1];
  if (!current) return { current: null, enough: true, blocks: past.length };
  return {
    enough: true, blocks: past.length,
    current: { start: current.start, reset: current.start + BLOCK_MS, ofPeak: (100 * current.cost) / peak, vsTypical: current.cost / (typical || 1) },
  };
}

/** Fewer replies than this on either side and before/after gives no verdict, only the numbers. */
const MIN_REQUESTS = 30;
/**
 * Compare a tracked action's metric before vs after it was applied. The measures are shares or
 * averages, so periods of different length compare fairly; `nBefore` / `nAfter` = Claude replies on each side.
 */
function beforeAfter(a: { id: string; server?: string | null }, before: Src, after: Src) {
  const b = metricFor(a, before), f = metricFor(a, after);
  if (!b || !f) return null;
  const diff = f.v - b.v;
  const rel = b.v > 0 ? diff / b.v : 0;
  const nBefore = before.requests || 0, nAfter = after.requests || 0;
  const verdict = nBefore < MIN_REQUESTS || nAfter < MIN_REQUESTS ? 'insufficient'
    : Math.abs(rel) < 0.1 ? 'same' : diff < 0 ? 'better' : 'worse';
  return { kind: b.kind, before: b.v, after: f.v, verdict, nBefore, nAfter };
}

export { buildReport, beforeAfter, metricFor, fiveHourBlocks, detectSpike, projectMoves, actionKey, actionServer, LIMITS, SNIPPETS, RULE_MARKER, MIN_REQUESTS };
