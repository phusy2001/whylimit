// Entries that read the same in every language (numbers, names). Spread into each language file.

import { k1, short } from './helpers';
export const common = {
  title: 'WhyLimit', k1, short,
  ctxBucket: (id: string, k: { warn: number; alert: number; }) => ({ short: `<${k.warn / 2}k`, mid: `${k.warn / 2}k–${k.warn}k`, high: `${k.warn}k–${k.alert}k`, long: `≥${k.alert}k` })[id] || id,
};
