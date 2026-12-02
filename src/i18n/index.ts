// All user-facing text. Plain-language first; the technical term is kept as a small note.

import { vi } from './vi';
import { en } from './en';
import { ja } from './ja';
import { zh } from './zh';
import { es } from './es';
import type { ActionItem, FormatInfo, Metric, MetricId, Report } from '../types';
import type { ActionText, MetricText, Texts } from './texts';

/** Every language the panel offers, keyed by the value of the `whylimit.language` setting. English is the fallback. */
const LANGS: Record<string, Texts> = { en, vi, ja, 'zh-CN': zh, es };
const get = (l: string): Texts => LANGS[l] || en;

/** The text of a suggestion. `t.action` is typed per kind; here the kind is only known at run time. */
const actionText = (t: Texts, a: ActionItem): ActionText => (t.action[a.id] as (a: ActionItem) => ActionText)(a);

/** The texts of a health card (its `desc` takes the card itself). */
const metricText = (t: Texts, m: Metric): MetricText<MetricId> => t.metric[m.id] as MetricText<MetricId>;

const NO_INFO: FormatInfo = { version: '', models: [], fallbackShare: 0, fastShare: 0, tokenGap: 0, costGap: 0, worst: [], unknownCostModels: [], keys: [] };
/** The format warnings of a report as text (panel and export), each closed with the Claude Code version and any unknown usage fields. */
const formatMessages = (rep: Pick<Report, 'formatIssues' | 'formatInfo'>, t: Texts): string[] => {
  const info = rep.formatInfo || NO_INFO;
  return (rep.formatIssues || []).filter((k) => t.formatIssue[k]).map((k) => `${t.formatIssue[k](info)} ${t.formatDiag(info)}`.trim());
};

export { vi, en, ja, zh, es, get, LANGS, actionText, metricText, formatMessages };
