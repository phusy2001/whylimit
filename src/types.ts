// Shared types: the shapes of the data that flow between the modules.
// Referenced from JavaScript as `import('./types').Price`, and imported as types from TypeScript.
import type { Texts } from './i18n/texts';

/** Price per token, in dollars. */
export interface Price {
  in: number;
  cw5: number;
  cw1h: number;
  cr: number;
  out: number;
}

/** Where a price came from: Claude Code's table, scaled from its own cost-state records, or the fixed fallback. */
export type ModelPrice = Price & { source: 'table' | 'derived' | 'fallback' };

/** One reply's token usage, as Claude Code writes it. */
export interface Usage {
  input_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  output_tokens?: number;
  cache_creation?: { ephemeral_1h_input_tokens?: number };
  output_tokens_details?: { thinking_tokens?: number };
  speed?: string | null;
}

/** Token counts split the way a price is, for one model. */
export interface TokenSplit { in: number; out: number; cr: number; cw5: number; cw1h: number }

/** Claude Code's own running totals for a session (a `cost-state` record; the last one in a session is its total). */
export interface CostState {
  session: string;
  cost: number;
  unknownCost: boolean;
  /** `noSplit`: the row had no 5-minute/1-hour split, so all its cache writes are in cw5. `web`: web-search requests (their fee is inside `cost`). */
  models: Record<string, TokenSplit & { cost: number; noSplit?: boolean; web?: number }>;
  /** A reply in the main transcript came after this record: the session was still running (or ended without a final record). */
  running?: boolean;
  /** The latest earlier record of the session that has models, for when this one (the last) has none. */
  prior?: CostState;
}

/** Claude Code's cost-state against WhyLimit's own figures, over the sessions that lie wholly inside the window. */
export interface Reconcile {
  sessions: number;
  /** Claude Code's cost for those sessions, and WhyLimit's. */
  theirCost: number;
  ourCost: number;
  /** |difference| / Claude Code's figure, tokens weighted by the fixed price ratios (so it does not depend on any price). */
  tokenGap: number;
  costGap: number;
  /** Largest cost gaps first: [model id, gap in $]. */
  worst: [string, number][];
  /** Models Claude Code counted in those sessions that no reply of ours used (its background calls): left out of the gaps, kept for diagnosis. */
  onlyTheirs: { models: string[]; cost: number };
}

/** Language-neutral facts the format messages quote. */
export interface FormatInfo {
  version: string;
  /** Models priced with the fixed fallback. */
  models: string[];
  /** 0..1: share of cost priced with the fallback; share of replies not in standard speed. */
  fallbackShare: number;
  fastShare: number;
  tokenGap: number;
  costGap: number;
  worst: string[];
  unknownCostModels: string[];
  /** Unknown usage keys and how many replies carry them. */
  keys: [string, number][];
}

/** Real % of a plan limit and when it resets. */
export interface UsageWindow {
  pct: number;
  resetsAt: number | null;
}

export interface CachedUtilization {
  fetchedAt: number;
  five: UsageWindow | null;
  week: UsageWindow | null;
}

/** What Claude Code caches in ~/.claude.json. */
export interface ClaudeState {
  stamp: number;
  prices: Record<string, Price>;
  util: CachedUtilization | null;
  mcpDisabled: Record<string, string[]>;
  known: boolean;
  signedIn: boolean | null;
}

/** [time ms, cost] of one request. */
export type CostPoint = [number, number];

/** A real % reading. */
export interface CalibPoint {
  t: number;
  kind: string;
  week: UsageWindow | null;
  five: UsageWindow | null;
}

/** A QuotaWindow whose live % is known. */
export type LiveWindow = QuotaWindow & { livePct: number };

/** A LiveWindow that also has today's use and the even daily pace (weekly limit with a budget). */
export type PacedWindow = LiveWindow & { todayPct: number; safePct: number };

/** Real % of a limit that this computer's transcripts do not explain (claude.ai, other computers, estimation error). */
export interface Unseen {
  pct: number;      // percentage points of the limit
  share: number;    // pct / realPct, 0..1
  n: number;        // comparison points behind the budget
  low: boolean;     // the points disagree a lot: less trustworthy
}

/** Estimated state of the 5-hour or weekly limit (the weekly one also has todayPct, safePct, daysLeft). */
export interface QuotaWindow {
  realPct: number | null;
  fetchedAt: number;
  resetsAt: number | null;
  livePct: number | null;
  estimated: boolean;
  budget?: number;
  n?: number;
  spread?: number | null;
  todayPct?: number;
  safePct?: number;
  daysLeft?: number | null;
  unseen?: Unseen | null;
}

/** ~/.claude/settings.json (only some keys are touched). */
export type ClaudeSettings = Record<string, any>;

/** One stored day of one project. */
export interface DaySummary {
  total: number;
  requests: number;
  cacheReadByCtx: { long: number };
  drivers: Record<string, { cost: number }>;
  baseline: { sum: number, n: number };
  bigCost: number;
  routine: { bigCost: number };
  autoCompacts: number;
}

/** ~/.claude/whylimit/daily.json. */
export interface HistoryData {
  version: 1;
  days: Record<string, Record<string, DaySummary>>;
}


// ---- transcripts (parse.ts) -------------------------------------------------------------------
/** One tool call of a reply; `key` = command/file/pattern. */
export interface Call {
  id: string;
  name: string;
  key: string;
  cmd?: string;
  limited?: boolean;
}

/** One model reply (side = sub-agent). */
export interface Req {
  t: number;
  usage: Usage;
  model?: string;
  side: boolean;
  skill?: string;
  mcp?: string;
  calls: Call[];
  session?: string;
}

/** A compaction; `pre` = context tokens before it. */
export interface Compact {
  t: number;
  trigger: 'manual' | 'auto';
  pre: number;
}

export interface Prompt {
  t: number;
  text: string;
}

/** What loadFile returns. */
export interface TranscriptFile {
  mtimeMs: number;
  title: string;
  branch: string;
  cwd: string;
  prompts: Prompt[];
  results: Map<string, number>;
  compacts: Compact[];
  fmt: { assistant: number, usable: number, version: string, keys: Record<string, number>, fast: number };
  /** Replies older than the 60-day limit that were not loaded. */
  dropped: number;
  costStates: CostState[];
  reqs: Req[];
  baseline: Record<string, number> | null;
}


// ---- thresholds (limits.ts) ---------------------------------------------------------------------
/** Auto-compaction points seen for a model (tokens). */
export interface CompactStats {
  at: number;
  min: number;
  max: number;
  n: number;
}

export interface Limits {
  warn: number;
  alert: number;
  source: 'manual' | 'learned' | 'default';
  fullK: number;
  minK: number;
  maxK: number;
}


// ---- analysis result (analyze.ts) ---------------------------------------------------------------
/** A big step in a conversation's size. */
export interface Jump {
  turn: number;
  delta: number;
  label: string;
  detail?: string;
}

export interface SessionInfo {
  title: string;
  cost: number;
  peakCtx: number;
  turns: number;
  first: number;
  last: number;
  points: number[];
  jumps: Jump[];
  compactAt: { turn: number, trigger: string }[];
  lim?: Limits;
}

/** What filled the context. */
export interface Driver {
  cost: number;
  tokens: number;
  events: number;
  carry: number;
}

export interface CommandStat {
  cost: number;
  calls: number;
  tokens: number;
  limited: number;
  example: string;
}

export interface ReadStat {
  cost: number;
  calls: number;
  tokens: number;
}

export interface Repeat {
  sid: string;
  kind: 'read' | 'bash';
  target: string;
  count: number;
  tokens: number;
}

export interface AnalysisResult {
  days: number;
  offsetDays: number;
  projectFilter: string;
  sessions: number;
  requests: number;
  total: number;
  tokenType: Record<string, number>;
  model: Record<string, number>;
  agent: Record<string, number>;
  skill: Record<string, number>;
  mcp: Record<string, number>;
  session: Record<string, number>;
  /** Cost per project folder. */
  project: Record<string, number>;
  day: Record<string, number>;
  hour: Record<string, number>;
  ctx: Limits;
  modelCost: Record<string, number>;
  cacheReadByCtx: Record<string, number>;
  drivers: Record<string, Driver>;
  format: { files: number, assistant: number, usable: number, version: string, unknownKeys: Record<string, number>, nonStandardSpeed: number };
  baseline: { sum: number, n: number };
  compactions: number;
  autoCompact: { n: number, preSum: number };
  longCtxSaving: number;
  thinking: number;
  /** Cost priced with the fixed fallback (model missing from the table and from cost-state), as share of the total. */
  priceFallback: { cost: number, share: number, models: string[] };
  /** Cost priced from a scale solved out of Claude Code's cost-state. */
  priceDerived: { cost: number, models: string[] };
  reconcile: Reconcile | null;
  /** Sessions whose cost-state says Claude Code does not know a model's price. */
  unknownCost: { sessions: number, models: string[] };
  commands: Record<string, CommandStat>;
  reads: Record<string, ReadStat>;
  repeats: Repeat[];
  bigCost: number;
  bigRefCost: number;
  routine: { cost: number, bigCost: number, saving: number, simpleCost: number, bySkill: Record<string, number> };
  sessionInfo: Record<string, SessionInfo>;
  latestBaseline: { parts: Record<string, number>, tokens: number, t: number, title: string } | null;
  times: CostPoint[] | null;
  lite: Record<string, Record<string, DaySummary>> | null;
  tier?: { ref: string | null, big: string[], ratio: number };
}


// ---- report (report.ts) -------------------------------------------------------------------------
export type Level = 'ok' | 'warn' | 'bad';

/** The fields every health card has. */
interface MetricBase {
  value: number;
  level: Level;
}

/** One health card; the fields depend on `id`. */
export type Metric =
  | (MetricBase & { id: 'longCtx' })
  | (MetricBase & { id: 'baseline' })
  | (MetricBase & { id: 'bigModel'; ref: string | null; big: string[]; ratio: number })
  | (MetricBase & { id: 'subagents' })
  | (MetricBase & { id: 'output'; thinkPct: number });

/** The ids of the health cards. */
export type MetricId = Metric['id'];

/** A health card of the given kind. */
export type MetricOf<K extends MetricId> = Extract<Metric, { id: K }>;

/** A suggestion; the fields depend on `id`. */
export type ActionItem =
  | { id: 'compact'; saving: number; auto: { n: number; preK: number } | null; warnK: number; copy: string }
  | { id: 'bash'; share: number; copy: string }
  | { id: 'read'; share: number; copy: string }
  | { id: 'assistant'; share: number; copy: string }
  | { id: 'baseline'; k: number; copy: string }
  | { id: 'mcp'; server: string; share: number; copy: string }
  | { id: 'fresh'; share: number }
  | { id: 'agent'; share: number }
  | { id: 'model'; share: number; ref: string | null | undefined; copy: string }
  | { id: 'routine'; share: number; saving: number; ref: string | null | undefined; big: string[]; copy: string };

/** A suggestion of the given kind. */
export type ActionOf<K extends ActionItem['id']> = Extract<ActionItem, { id: K }>;

export interface TopSession {
  id: string;
  title: string;
  share: number;
  peakK: number;
  turns: number;
  date: string;
}

export interface Trend {
  pct: number;
  days: number;
  topSession: TopSession | null;
}

/** One project's share of the period and how it moved against the period before (null = it did not exist then). */
export interface ProjectMove {
  project: string;
  share: number;
  pct: number | null;
}

/** Today costs far more than a typical recent day. `ratio` is today / the median of the previous active days. */
export interface Spike {
  ratio: number;
}

export interface ChartBar {
  key: string;
  at: number;
  hour?: number;
  value: number;
  partial: boolean;
}

export interface Chart {
  mode: 'hour' | 'day';
  bars: ChartBar[];
}

export interface DriverRow {
  id: string;
  share: number;
  avgK: number;
  events: number;
  carried: number;
}

/** EstimateQuota result. */
export interface Quota {
  five: QuotaWindow | null;
  week: QuotaWindow | null;
  lastCalibration?: number | null;
  source?: string | null;
}

export interface BaselineGroup {
  id: string;
  tokens: number;
  items: { name: string, tokens: number }[];
}

export interface BaselineView {
  tokens: number;
  title: string;
  date: string;
  groups: BaselineGroup[];
}

export interface Culprits {
  baseline: BaselineView | null;
  commands: { key: string, share: number, calls: number, avgTok: number, limitedPct: number, example: string }[];
  reads: { file: string, share: number, calls: number, avgTok: number }[];
  repeats: (Repeat & { title: string })[];
  routine: { share: number, bigShare: number, saving: number, simple: number, ref?: string | null, big?: string[], bySkill: { skill: string, share: number }[] };
}

/** The current 5-hour block against the past ones. */
export type FiveBlocks =
  | { enough: false; current: { start: number; reset: number } | null }
  | { enough: true; blocks: number; current: { start: number; reset: number; ofPeak: number; vsTypical: number } | null };

/** The language-neutral report: ids and numbers only, i18n turns it into text. `five`, `formatIssues`, `signedIn` and `hasHistory` are added by engine.ts. */
export interface Report {
  empty: boolean;
  days: number;
  ctxK: { warn: number, alert: number, source: string, fullK: number };
  headline: { healthy: boolean; cause: MetricId; savingPct: number };
  metrics: Metric[];
  actions: ActionItem[];
  topSessions: TopSession[];
  trend: Trend | null;
  movers: ProjectMove[];
  spike?: Spike | null;
  quota: Quota;
  chart: Chart;
  drivers: DriverRow[];
  sessions: number;
  requests: number;
  baselineK: number;
  compactions: number;
  autoCompacts: number;
  culprits: Culprits;
  five?: FiveBlocks | null;
  formatIssues?: string[];
  formatInfo?: FormatInfo;
  signedIn?: boolean | null;
  /** N when WhyLimit's cost is within N% of Claude Code's own estimate (enough sessions, gap under 15%), else null. */
  costGapPct?: number | null;
  hasHistory?: boolean;
}

/** An analysis or a stored day summary: the fields metricFor reads. */
export interface MetricSource {
  total: number;
  requests?: number;
  cacheReadByCtx: Record<string, number>;
  drivers: Record<string, { cost: number }>;
  baseline: { sum: number, n: number };
  bigCost?: number;
  model?: Record<string, number>;
  routine: { bigCost?: number };
}


// ---- engine (engine.ts) and its worker protocol (worker.ts) ------------------------------------
/** What engine.ts needs from the VS Code settings. */
export interface Config {
  workspace: string;
  projectName: string;
  scope: 'workspace' | 'all';
  days: number;
  extraDirs: string[];
  warnK: number;
  alertK: number;
  routineSkills: string[];
}

/** A suggestion the user applied (or that was detected as applied). */
export interface AppliedEntry {
  key: string;
  a: { id: string, server: string | null };
  at: number;
  auto?: boolean;
  how?: string;
}

export interface BeforeAfter {
  kind: 'pct' | 'k';
  before: number;
  after: number;
  verdict: string;
  nBefore: number;
  nAfter: number;
}

/** An entry with its before/after measure. */
export type AppliedView = AppliedEntry & { pending?: boolean, ba?: BeforeAfter | null };

export interface Handoff {
  title: string;
  branch: string;
  prompts: string[];
  edited: string[];
  ctx: number;
}

export interface Week {
  week: string;
  at: number;
  total: number;
  days: number;
}

export interface HistoryState {
  weeks: Week[];
  retention: { days: number, explicit: boolean };
  weekBudget: number;
}

export interface ComputeState {
  applied: AppliedView[];
  handoff: Handoff | null;
  history?: HistoryState | null;
}

export interface ComputeInput {
  applied?: AppliedEntry[];
  dismissed?: string[];
  calib?: CalibPoint[];
  days?: number;
}

export interface ComputeResult {
  R: AnalysisResult;
  rep: Report;
  days: number;
  scope: 'workspace' | 'all';
  fellBack: boolean;
  projectName: string;
  state: ComputeState;
  added: AppliedEntry[];
  calib: CalibPoint[] | null;
}

/** One running session for the status bar. */
export interface SessionStatus {
  sid: string;
  title: string;
  ctx: number;
  model?: string | null;
  ageMs: number;
  compacted: boolean;
  level: Level;
  lim: Limits;
}

export interface StatusResult {
  sessions: SessionStatus[];
  Q: Quota | null;
  signedIn: boolean | null;
  spike: Spike | null;
  defaults: { warn: number, alert: number, source: Limits['source'], fullK: number };
  calib: CalibPoint[] | null;
}

/** Context size of one running session, from the file tail. */
export interface SessionTail {
  ctx: number;
  ageMs: number;
  model?: string | null;
  compacted?: boolean;
  title: string;
  sid: string;
  file: string;
}

/** Extension.ts -> worker.ts: call engine function `fn`. */
export interface WorkerRequest {
  id: number;
  fn: string;
  args?: any[];
}

/** Worker.ts -> extension.ts. */
export interface WorkerResponse {
  id: number;
  result?: any;
  error: string | null;
}


// ---- panel (render.ts, ui/markdown.ts) ----------------------------------------------------------
/** Every user-facing text; vi.ts and en.ts are both typed with it (see i18n/texts.ts). */
export type { Texts };

/** Engine state plus what extension.ts adds. */
export type PanelState = ComputeState & { guard: { installed: boolean, count: number }, session?: string | null };

/** Everything html() needs. */
export type ViewModel = Omit<ComputeResult, 'state'> & { t: Texts, state: PanelState };


// ---- extension.ts ---------------------------------------------------------------------------------
/** Panel (ui/client.js) -> extension. */
export type WebviewMessage = { c: 'days', v: number } | { c: 'scope', v: string } | { c: 'lang'; v: string } | { c: 'session', v: string } | { c: 'copy', v: unknown }   | { c: 'calibrate' } | { c: 'export' } | { c: 'guard', v: boolean } | { c: 'keepHistory' } | { c: 'openSettings' } | { c: 'refresh' }   | { c: 'apply', v: { id: string, server?: string | null } } | { c: 'untrack', v: string };

/** A ComputeResult with the panel's extra state. */
export type PanelData = Omit<ComputeResult, 'state'> & { state: PanelState };

/** The functions worker.ts can run. */
export type EngineApi = typeof import('./engine');


// ---- one analysis run (requests.ts, attribution.ts) --------------------------------------------
/** A main-thread request with its price and context size. */
export interface MainReq {
  r: Req;
  P: ModelPrice;
  cwRate: number;
  ctx: number;
  sid: string;
}

/** L8 = day/project summary; drv = records a top-down cost. */
export interface Sink {
  L8: (t: number) => DaySummary;
  drv: (id: string, tok: number, cost: number, carry: number, t: number) => void;
}

/** Shared by the steps of one analyze() call. */
export interface RunState {
  R: AnalysisResult;
  since: number;
  until: number;
  seen: Set<string>;
  limCache: Record<string, Limits>;
  routine: Set<string>;
  tier: { ref: { id: string, label: string, price: ModelPrice } | null, isBig: (m: string | null | undefined) => boolean };
  refP: ModelPrice | null;
  bigByLabel: Record<string, number>;
  /** Cost per model priced without the table, by source. */
  srcCost: { fallback: Record<string, number>, derived: Record<string, number> };
  /** Per session: our tokens (fixed-ratio weighted) and cost per model, and whether part of it lies outside the window. */
  sess: Map<string, { partial: boolean, models: Record<string, { w: number, wc: number, cost: number }> }>;
}
