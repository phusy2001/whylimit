'use strict';
// Shared time units and ranking, so no module redefines them.
const HOUR = 3600e3;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
/** Worst-first ordering of a traffic-light level. */
const RANK = { ok: 0, warn: 1, bad: 2 };

module.exports = { HOUR, DAY, WEEK, RANK };
