// The shape every language must provide: vi.ts and en.ts are both typed `Texts`, so a missing key,
// a different parameter or a different return type in one language fails `npm run typecheck`.
import type { ActionItem, ActionOf, BaselineView, BeforeAfter, Culprits, FiveBlocks, FormatInfo, Handoff, Jump, Limits, LiveWindow, MetricId, MetricOf, PacedWindow, ProjectMove, Repeat, Report, SessionStatus, TopSession, Unseen } from '../types';

type Block = NonNullable<Extract<FiveBlocks, { enough: true }>['current']>;

/** The texts of one health card; `desc` gets the card itself to read its own numbers (methods stay bivariant, so callers may pass any card). */
export interface MetricText<K extends MetricId> {
  name: string;
  tech: string | ((k: { alert: number }) => string);
  desc(v: number, m?: MetricOf<K>): string;
  analogy: string;
}

/** The texts of one suggestion: title, body and the copy button's label (when it has one). */
export interface ActionText {
  t: string;
  b: string;
  btn?: string;
}

export interface Texts {
  lang: string;
  sub: (r: {
    sessions: number;
    requests: number;
  }, days: number, where: string) => string;
  note: string;
  empty: string;
  noHistory: {
    title: string;
    body: string;
    btn: string;
  };
  analyzing: string;
  scope: string;
  scopeProject: (n: string) => string;
  scopeProjectTip: (n: string) => string;
  scopeAll: string;
  periodPre: string;
  periodPost: string;
  btnRefresh: string;
  /** The language's own name, shown in the language picker. */
  langName: string;
  updated: {
    now: string;
    min: (m: number | string) => string;
    hour: (h: number | string) => string;
  };
  tabs: {
    overview: string;
    culprits: string;
    sessions: string;
    progress: string;
  };
  headlineGood: string;
  headlineCause: Record<MetricId, string>;
  saving: (p: number) => string;
  level: Record<string, string>;
  secHealth: string;
  metric: { [K in MetricId]: MetricText<K> };
  secActions: string;
  copied: string;
  btnApplied: string;
  tracking: string;
  trackingAuto: string;
  autoTag: string;
  action: { [K in ActionItem['id']]: (a: ActionOf<K>) => ActionText };
  actionName: Record<string, string>;
  noActions: string;
  secTrend: string;
  trendUp: (p: number, d: number) => string;
  trendDown: (p: number, d: number) => string;
  trendFlat: (d: number) => string;
  trendTop: (s: TopSession) => string;
  trendNone: string;
  spikeLine: (ratio: number) => string;
  secMovers: string;
  moverRow: (m: ProjectMove) => string;
  secQuota: string;
  five: {
    title: string;
    weekTitle: string;
    none: string;
    time: (c: {
      start: number;
      reset: number;
    }) => string;
    used: (c: Block) => string;
    warn: string;
    notEnough: string;
    note: string;
  };
  quotaOn: (w: LiveWindow) => string;
  fiveOn: (x: LiveWindow) => string;
  quotaSource: string;
  quotaSpread: (b: {
    n: number;
    spread: number;
  }) => string;
  quotaFew: (n: number) => string;
  quotaUnseen: (u: Unseen, weekly: boolean) => string;
  quotaStale: (d: number) => string;
  pace: (q: PacedWindow) => string;
  quotaOff: string;
  /** The real quota as the panel's headline for a signed-in user. */
  quotaHeadline: (f: LiveWindow | null, w: LiveWindow | null) => string;
  /** How to read the cost-derived figures: short label per mode, footnote per mode, and the match with Claude Code's own estimate. */
  costLabel: { quota: string; equivalent: string; api: string };
  costTip: { equivalent: string; api: string };
  costMatch: (n: number) => string;
  quotaApiKey: string;
  btnCalibrate: string;
  btnRecalibrate: string;
  secSessions: string;
  sessionRow: (s: TopSession) => string;
  secDaily: string;
  secHourly: string;
  chartNote: string;
  wd: string[];
  dm: (d: Date) => string;
  hh: (h: number) => string;
  today: string;
  nowHour: string;
  advanced: string;
  advIntro: string;
  step1: string;
  step2: string;
  step3: string;
  step3note: (r: Report) => string;
  thSource: string;
  thShare: string;
  thSize: string;
  thEvents: string;
  thCarried: string;
  overview: string;
  byModel: string;
  byAgent: string;
  bySkill: string;
  byMcp: string;
  bySession: string;
  tokenType: Record<string, string>;
  agent: Record<string, string>;
  driver: (id: string) => string;
  secBaseline: string;
  baselineIntro: (b: BaselineView) => string;
  baselineNone: string;
  group: Record<string, {
    n: string;
    h: string;
  }>;
  secCommands: string;
  commandsIntro: string;
  thCommand: string;
  thCalls: string;
  thAvgOut: string;
  thLimited: string;
  commandsNone: string;
  limitedHint: string;
  secGuard: string;
  guardIntro: string;
  guardOn: (n: number) => string;
  guardOff: string;
  btnInstallGuard: string;
  btnUninstallGuard: string;
  guardConfirm: string;
  guardConfirmBtn: string;
  guardInstalled: string;
  guardRemoved: string;
  guardBadSettings: string;
  guardNoNode: string;
  formatIssue: Record<string, (x: FormatInfo) => string>;
  formatDiag: (x: FormatInfo) => string;
  secRepeats: string;
  repeatsIntro: string;
  repeatRow: (x: Repeat & {
    title: string;
  }) => string;
  repeatsNone: string;
  secRoutine: string;
  routineLine: (r: Culprits["routine"]) => string;
  routineNone: string;
  routineShort: string;
  routineHint: string;
  secTimeline: string;
  pickSession: string;
  timelineNote: (k: {
    warn: number;
    alert: number;
  }) => string;
  jumpRow: (j: Jump, name: string) => string;
  compacts: (manual: number, auto: number) => string;
  secHandoff: string;
  handoffIntro: (f: Handoff) => string;
  btnHandoff: string;
  handoffNone: string;
  btnHandoffAi: string;
  handoffChoice: string;
  handoffAiPrompt: string;
  handoffText: (f: Handoff) => string;
  secApplied: string;
  secLongTerm: string;
  longTermIntro: string;
  longTermNone: string;
  longTermNoteLimit: string;
  longTermNoteMax: string;
  weekOf: (d: string) => string;
  weekPctLimit: (v: string) => string;
  weekPctMax: (v: string) => string;
  weekDays: (n: number) => string;
  retentionShort: (d: number) => string;
  retentionOk: (d: number) => string;
  btnKeep: string;
  welcome: (w: {
    sessions: number;
    days: number;
  }) => string;
  welcomeShort: (d: number) => string;
  welcomeEmpty: string;
  btnWelcomeOpen: string;
  fellBack: (p: string) => string;
  keepConfirm: string;
  keepDone: string;
  appliedIntro: string;
  appliedNone: string;
  appliedSince: (d: string) => string;
  appliedPending: string;
  appliedValue: (x: BeforeAfter) => string;
  verdict: Record<string, string>;
  insufficientNote: (n: number) => string;
  btnUntrack: string;
  secWeekly: string;
  weeklyIntro: string;
  btnExport: string;
  weeklyNotify: (h: string, tr: string | undefined) => string;
  btnOpen: string;
  exported: (p: string) => string;
  md: {
    title: (d: string) => string;
    period: (days: number, scope: string) => string;
    verdict: string;
    health: string;
    actions: string;
    culprits: string;
    baseline: string;
    commands: string;
    sessions: string;
    disclaimer: string;
    session: (i: number) => string;
  };
  status: {
    idle: string;
    ok: (k: number) => string;
    warn: (k: number) => string;
    bad: (k: number) => string;
    tip: string;
    tipLimits: (w: number, a: number, l: Partial<Limits>) => string;
    tipNoQuota: string;
    tipPace: (q: PacedWindow) => string;
    near5: (p: number | string) => string;
    nearWeek: (p: number | string) => string;
    more: (n: number) => string;
    tipSessions: (n: number) => string;
    tipSession: (s: SessionStatus) => string;
    tipQuota: (f: LiveWindow | null, w: LiveWindow | null) => string;
    tipUnseen: (u: Unseen, weekly: boolean) => string;
    alert: (k: number) => string;
    alertBtn: string;
    alertHandoff: string;
    spikeAlert: (ratio: number) => string;
  };
  calibrate: {
    prompt: string;
    invalid: string;
    noData: string;
    done: (p: number | string) => string;
    autoNote: string;
  };
  title: string;
  k1: (x: number) => string;
  short: (p: string) => string;
  ctxBucket: (id: string, k: {
    warn: number;
    alert: number;
  }) => string;
};
export {
}
