// What the cost-derived figures mean for this user. Subscription (signed in) users are limited by the real 5-hour and
// weekly quota, and cost is only an API-price equivalent used to compare drivers and sessions. API-key users have no
// quota: the estimated API cost is the real money. Pure; shared by the panel, the export and the status bar.
import { isLive } from './quota';
import type { Quota, Reconcile, Report, Texts } from './types';

/** 'quota' = signed in with a live quota figure; 'equivalent' = signed in without one yet; 'api' = no Claude account (API key). */
export type CostMode = 'quota' | 'equivalent' | 'api';

/** Enough sessions and spend to compare with Claude Code's own estimate, and the largest gap that still counts as "within". */
const GAP_MIN_SESSIONS = 3, GAP_MIN_COST = 1, GAP_WARN = 0.15;

/** An unknown sign-in state (null/undefined) is treated as signed in, like the "no figures yet" hint always was. */
function costMode(signedIn: boolean | null | undefined, quota: Partial<Quota> | null | undefined): CostMode {
  if (signedIn === false) return 'api';
  return quota && (isLive(quota.five) || isLive(quota.week)) ? 'quota' : 'equivalent';
}

/** N for "within N% of Claude Code's own estimate", or null when there is nothing to say (no data, too few sessions or too little spend — the same minimum the format warnings use — or either gap too big: a token gap means the cost gap is not about prices). */
function reconcileNote(rc: Pick<Reconcile, 'sessions' | 'costGap' | 'tokenGap' | 'theirCost'> | null | undefined): number | null {
  if (!rc || rc.sessions < GAP_MIN_SESSIONS || !(rc.theirCost >= GAP_MIN_COST) || !Number.isFinite(rc.costGap)) return null;
  if (!(Math.abs(rc.tokenGap) < GAP_WARN)) return null;
  const gap = Math.abs(rc.costGap);
  return gap < GAP_WARN ? Math.round(gap * 100) : null;
}

/** How the report's cost-derived figures are labelled: the short label, the footnote, and (API-key users only) the match note. */
function costParts(rep: Pick<Report, 'signedIn' | 'quota' | 'costGapPct'>, t: Texts) {
  const mode = costMode(rep.signedIn, rep.quota);
  const match = mode === 'api' && rep.costGapPct != null ? t.costMatch(rep.costGapPct) : '';
  return { mode, label: t.costLabel[mode], tip: mode === 'api' ? t.costTip.api : t.costTip.equivalent, match };
}

/** The real quota as one line (signed in with a live figure), else ''. */
function quotaHeadline(rep: Pick<Report, 'signedIn' | 'quota'>, t: Texts): string {
  const Q = rep.quota;
  if (costMode(rep.signedIn, Q) !== 'quota' || !Q) return '';
  return t.quotaHeadline(isLive(Q.five) ? Q.five : null, isLive(Q.week) ? Q.week : null);
}

export { costMode, costParts, quotaHeadline, reconcileNote, GAP_MIN_SESSIONS, GAP_MIN_COST, GAP_WARN };
