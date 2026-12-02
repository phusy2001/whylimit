'use strict';
// Entries that read the same in every language (numbers, names). Spread into each language file.
const { k1, short } = require('./helpers');

module.exports = {
  title: 'WhyLimit', k1, short,
  ctxBucket: (id, k) => ({ short: `<${k.warn / 2}k`, mid: `${k.warn / 2}k–${k.warn}k`, high: `${k.warn}k–${k.alert}k`, long: `≥${k.alert}k` })[id] || id,
};
