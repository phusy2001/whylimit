// Shared time units and ranking, so no module redefines them.
const HOUR = 3600e3;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
/** Worst-first ordering of a traffic-light level. */
const RANK: Record<string, number> = { ok: 0, warn: 1, bad: 2 };

export { HOUR, DAY, WEEK, RANK };
