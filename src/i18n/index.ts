// All user-facing text. Plain-language first; the technical term is kept as a small note.

import { vi } from './vi';
import { en } from './en';
import { ja } from './ja';
import { zh } from './zh';
import { es } from './es';
import type { ActionItem, Metric, MetricId } from '../types';
import type { ActionText, MetricText, Texts } from './texts';

/** Every language the panel offers, keyed by the value of the `whylimit.language` setting. English is the fallback. */
const LANGS: Record<string, Texts> = { en, vi, ja, 'zh-CN': zh, es };
const get = (l: string): Texts => LANGS[l] || en;

/** The text of a suggestion. `t.action` is typed per kind; here the kind is only known at run time. */
const actionText = (t: Texts, a: ActionItem): ActionText => (t.action[a.id] as (a: ActionItem) => ActionText)(a);

/** The texts of a health card (its `desc` takes the card itself). */
const metricText = (t: Texts, m: Metric): MetricText<MetricId> => t.metric[m.id] as MetricText<MetricId>;

export { vi, en, ja, zh, es, get, LANGS, actionText, metricText };
