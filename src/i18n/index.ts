// All user-facing text. Plain-language first; the technical term is kept as a small note.

import { vi } from './vi';
import { en } from './en';
import type { ActionItem, Metric, MetricId } from '../types';
import type { ActionText, MetricText, Texts } from './texts';

const get = (l: string): Texts => (l === 'en' ? en : vi);

/** The text of a suggestion. `t.action` is typed per kind; here the kind is only known at run time. */
const actionText = (t: Texts, a: ActionItem): ActionText => (t.action[a.id] as (a: ActionItem) => ActionText)(a);

/** The texts of a health card (its `desc` takes the card itself). */
const metricText = (t: Texts, m: Metric): MetricText<MetricId> => t.metric[m.id] as MetricText<MetricId>;

export { vi, en, get, actionText, metricText };
