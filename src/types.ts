// Shared types: the shapes of the data that flow between the modules.
// Referenced from JavaScript as `import('./types').Price`, and imported as types from TypeScript.

/** $ per token */
export interface Price {
  in: number;
  cw5: number;
  cw1h: number;
  cr: number;
  out: number;
}

export type ModelPrice = Price & { source: 'table' | 'fallback' };

/** one reply's token usage, as Claude Code writes it */
export interface Usage {
  input_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  output_tokens?: number;
  cache_creation?: { ephemeral_1h_input_tokens?: number };
  output_tokens_details?: { thinking_tokens?: number };
}

/** real % of a plan limit and when it resets */
export interface UsageWindow {
  pct: number;
  resetsAt: number | null;
}

export interface CachedUtilization {
  fetchedAt: number;
  five: UsageWindow | null;
  week: UsageWindow | null;
}

/** what Claude Code caches in ~/.claude.json */
export interface ClaudeState {
  stamp: number;
  prices: Record<string, Price>;
  util: CachedUtilization | null;
  mcpDisabled: Record<string, string[]>;
  known: boolean;
  signedIn: boolean | null;
}

/** [time ms, cost] of one request */
export type CostPoint = [number, number];

/** a real % reading */
export interface CalibPoint {
  t: number;
  kind: string;
  week: UsageWindow | null;
  five: UsageWindow | null;
}

/** estimated state of the 5-hour or weekly limit (the weekly one also has todayPct, safePct, daysLeft) */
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
}

/** ~/.claude/settings.json (only some keys are touched) */
export type ClaudeSettings = Record<string, any>;

/** one stored day of one project */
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

/** ~/.claude/whylimit/daily.json */
export interface HistoryData {
  version: 1;
  days: Record<string, Record<string, DaySummary>>;
}


// ---- transcripts (parse.js) -------------------------------------------------------------------
/** one tool call of a reply; `key` = command/file/pattern */
export interface Call {
  id: string;
  name: string;
  key: string;
  cmd?: string;
  limited?: boolean;
}

/** one model reply (side = sub-agent) */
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

/** a compaction; `pre` = context tokens before it */
export interface Compact {
  t: number;
  trigger: 'manual' | 'auto';
  pre: number;
}

export interface Prompt {
  t: number;
  text: string;
}

/** what loadFile returns */
export interface TranscriptFile {
  mtimeMs: number;
  title: string;
  branch: string;
  cwd: string;
  prompts: Prompt[];
  results: Map<string, number>;
  compacts: Compact[];
  fmt: { assistant: number, usable: number };
  reqs: Req[];
  baseline: Record<string, number> | null;
}


// ---- thresholds (limits.js) ---------------------------------------------------------------------
/** auto-compaction points seen for a model (tokens) */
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


// ---- analysis result (analyze.js) ---------------------------------------------------------------
/** a big step in a conversation's size */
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

/** what filled the context */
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
  day: Record<string, number>;
  hour: Record<string, number>;
  ctx: Limits | null;
  modelCost: Record<string, number>;
  cacheReadByCtx: Record<string, number>;
  drivers: Record<string, Driver>;
  format: { files: number, assistant: number, usable: number };
  baseline: { sum: number, n: number };
  compactions: number;
  autoCompact: { n: number, preSum: number };
  longCtxSaving: number;
  thinking: number;
  priceSource: 'table' | 'fallback';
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


// ---- report (report.js) -------------------------------------------------------------------------
export type Level = 'ok' | 'warn' | 'bad';

/** one health card */
export interface Metric {
  id: string;
  value: number;
  level: Level;
  ref?: string | null;
  big?: string[];
  ratio?: number;
  thinkPct?: number;
}

/** a suggestion; which fields are set depends on `id` */
export interface ActionItem {
  id: string;
  saving?: number;
  share?: number;
  auto?: { n: number, preK: number } | null;
  warnK?: number;
  copy?: string;
  k?: number;
  server?: string;
  ref?: string | null;
  big?: string[];
}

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

/** estimateQuota result */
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

/** the current 5-hour block against the past ones */
export interface FiveBlocks {
  enough: boolean;
  blocks?: number;
  current: { start: number, reset: number, ofPeak?: number, vsTypical?: number } | null;
}

/** (the last four are added by engine.js)  language-neutral: ids and numbers only; i18n turns it into text */
export interface Report {
  empty: boolean;
  days: number;
  ctxK: { warn: number, alert: number, source: string, fullK: number };
  headline: { healthy: boolean, cause: string, savingPct: number };
  metrics: Metric[];
  actions: ActionItem[];
  topSessions: TopSession[];
  trend: Trend | null;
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
  signedIn?: boolean | null;
  hasHistory?: boolean;
}

/** an analysis or a stored day summary: the fields metricFor reads */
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


// ---- engine (engine.js) and its worker protocol (worker.js) ------------------------------------
/** what engine.js needs from the VS Code settings */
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

/** a suggestion the user applied (or that was detected as applied) */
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

/** an entry with its before/after measure */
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

/** one running session for the status bar */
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
  defaults: { warn: number, alert: number, source: Limits['source'], fullK: number };
  calib: CalibPoint[] | null;
}

/** context size of one running session, from the file tail */
export interface SessionTail {
  ctx: number;
  ageMs: number;
  model?: string | null;
  compacted?: boolean;
  title: string;
  sid: string;
  file: string;
}

/** extension.js -> worker.js: call engine function `fn` */
export interface WorkerRequest {
  id: number;
  fn: string;
  args?: any[];
}

/** worker.js -> extension.js */
export interface WorkerResponse {
  id: number;
  result?: any;
  error: string | null;
}


// ---- panel (render.js, ui/markdown.js) ----------------------------------------------------------
/** every user-facing text; English must have the same shape */
export type Texts = typeof import('./i18n/vi').vi;

/** engine state plus what extension.js adds */
export type PanelState = ComputeState & { guard: { installed: boolean, count: number }, session?: string | null };

/** everything html() needs */
export type ViewModel = Omit<ComputeResult, 'state'> & { t: Texts, state: PanelState };


// ---- extension.js ---------------------------------------------------------------------------------
/** panel (ui/client.js) -> extension.js */
export type WebviewMessage = { c: 'days', v: number } | { c: 'scope', v: string } | { c: 'lang' } | { c: 'session', v: string } | { c: 'copy', v: unknown }   | { c: 'calibrate' } | { c: 'export' } | { c: 'guard', v: boolean } | { c: 'keepHistory' } | { c: 'openSettings' } | { c: 'refresh' }   | { c: 'apply', v: { id: string, server?: string | null } } | { c: 'untrack', v: string };

/** a ComputeResult with the panel's extra state */
export type PanelData = Omit<ComputeResult, 'state'> & { state: PanelState };

/** the functions worker.js can run */
export type EngineApi = typeof import('./engine');


// ---- one analysis run (requests.js, attribution.js) --------------------------------------------
/** a main-thread request with its price and context size */
export interface MainReq {
  r: Req;
  P: ModelPrice;
  cwRate: number;
  ctx: number;
  sid: string;
}

/** L8 = day/project summary; drv = records a top-down cost */
export interface Sink {
  L8: (t: number) => DaySummary;
  drv: (id: string, tok: number, cost: number, carry: number, t: number) => void;
}

/** shared by the steps of one analyze() call */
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
}
