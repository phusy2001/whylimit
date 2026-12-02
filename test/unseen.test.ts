// Unseen usage: the part of the real 5-hour / weekly figure that this computer's transcripts do not explain.
// Pure estimateQuota: a history of requests plus calibration points whose real % includes usage from elsewhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateQuota, shownUnseen, FIVE, WEEK } from '../src/quota';
import type { CalibPoint, CostPoint } from '../src/types';

const HOUR = 3600e3;
const NOW = Date.UTC(2026, 5, 15, 12);
const close = (x: number, y: number, msg: string, tol = 1e-6) => assert.ok(Math.abs(x - y) < tol * Math.max(1, Math.abs(y)), `${msg}: ${x} vs ${y}`);

/**
 * `locals[k]` = local cost in the window of point k (k = 0 is the latest, k = 1 the one a period before, ...).
 * The real % of point k is 100 * (local + unseen) / budget, or `reals[k]` when given.
 * Each window is [t - 3P/4, t]; the point's limit resets P/4 after t, so the latest figure is still current.
 */
function scenario(kind: 'five' | 'week', { locals, budget = 4000, unseen = 0, reals, covered = true }: { locals: number[]; budget?: number; unseen?: number; reals?: number[]; covered?: boolean }) {
  const P = kind === 'five' ? FIVE : WEEK;
  const times: CostPoint[] = [];
  const calib: CalibPoint[] = [];
  locals.forEach((L, k) => {
    const t = NOW - 1000 - k * P;
    const start = t - (3 * P) / 4;
    for (let j = 0; j < 20; j++) times.push([start + ((j + 0.5) * (3 * P)) / 4 / 20, L / 20]);
    const pct = reals ? reals[k] : (100 * (L + unseen)) / budget;
    const w = { pct, resetsAt: t + P / 4 };
    calib.push({ t, kind: 'auto', week: kind === 'week' ? w : null, five: kind === 'five' ? w : null });
  });
  if (covered) times.push([NOW - (locals.length - 1) * P - 1000 - (3 * P) / 4 - 2 * HOUR, 0]); // history starts before the oldest window
  // Not covered: the history begins well inside the latest window, so no window is fully known.
  const kept = covered ? times : times.filter((x) => x[0] >= NOW - 1000 - (3 * P) / 4 + 2 * HOUR);
  return estimateQuota({ times: kept, calib, now: NOW });
}
const win = (Q: ReturnType<typeof estimateQuota>, kind: 'five' | 'week') => Q[kind]!;

for (const kind of ['five', 'week'] as const) {
  test(`unseen (${kind}): no outside usage gives about zero and is not shown`, () => {
    const w = win(scenario(kind, { locals: [800, 3000, 3000, 3000, 3000], unseen: 0 }), kind);
    assert.ok(w.unseen, 'computed');
    close(w.unseen!.pct, 0, 'pct', 1e-6);
    assert.equal(shownUnseen(w), null);
    assert.equal(w.unseen!.low, false);
  });

  test(`unseen (${kind}): steady outside usage is recovered, never overstated`, () => {
    const trueUnseen = (100 * 400) / 4000; // 10 points of the limit
    const w = win(scenario(kind, { locals: [800, 3000, 3000, 3000, 3000], unseen: 400 }), kind);
    const u = w.unseen!;
    assert.ok(u.pct <= trueUnseen + 1e-6, `not above the truth: ${u.pct}`);
    assert.ok(u.pct >= 0.6 * trueUnseen, `within 40% of the truth: ${u.pct}`);
    close(u.share, u.pct / w.realPct!, 'share');
    assert.equal(u.n, 5);
    assert.deepEqual(shownUnseen(w), u, 'big enough to show');
    // The median budget (and what hangs on it) is untouched: it still folds typical unseen usage in.
    const ests = [800, 3000, 3000, 3000, 3000].map((L) => L / ((L + 400) / 4000));
    close(w.budget!, [...ests].sort((a, b) => a - b)[2], 'median budget');
    close(w.livePct!, w.realPct!, 'no usage since the real figure');
  });

  test(`unseen (${kind}): fewer than 4 points gives null, 4 are enough`, () => {
    assert.ok(!win(scenario(kind, { locals: [800, 3000, 3000], unseen: 400 }), kind).unseen);
    assert.ok(win(scenario(kind, { locals: [800, 3000, 3000, 3000], unseen: 400 }), kind).unseen);
  });

  test(`unseen (${kind}): a latest figure under 10% gives null`, () => {
    const w = win(scenario(kind, { locals: [300, 3000, 3000, 3000, 3000], unseen: 0 }), kind); // 7.5%
    assert.ok(w.realPct! < 10 && w.budget, 'still a budget from the older points');
    assert.ok(!w.unseen);
  });

  test(`unseen (${kind}): a window history does not cover gives null`, () => {
    const w = win(scenario(kind, { locals: [800, 3000, 3000, 3000, 3000], unseen: 400, covered: false }), kind);
    assert.ok(!w.unseen);
  });

  test(`unseen (${kind}): points that disagree a lot are flagged low confidence`, () => {
    const w = win(scenario(kind, { locals: [1000, 1000, 1000, 1000, 1000], reals: [40, 25, 50, 10, 20] }), kind);
    assert.ok(w.spread! > 50, `spread ${w.spread}`);
    assert.equal(w.unseen!.low, true);
    close(w.unseen!.pct, 20, 'p75 budget 5000: 40 - 100*1000/5000');
    assert.ok(shownUnseen(w));
    const agree = win(scenario(kind, { locals: [800, 3000, 3000, 3000, 3000], unseen: 400 }), kind);
    assert.equal(agree.unseen!.low, false);
  });
}

test('unseen: small or minor residuals are computed but not shown', () => {
  // 3 points of 40%: under 5 points; and 6 of 80: under 15% of the real figure
  const small = win(scenario('five', { locals: [3900, 4000, 4000, 4000, 4000], reals: [40, 41, 41, 41, 41] }), 'five');
  assert.ok(small.unseen && shownUnseen(small) === null);
  const w: any = { unseen: { pct: 6, share: 0.1, n: 5, low: false } };
  assert.equal(shownUnseen(w), null);
  assert.equal(shownUnseen({ unseen: { pct: 4.9, share: 0.5, n: 5, low: false } } as any), null);
  assert.ok(shownUnseen({ unseen: { pct: 5, share: 0.15, n: 5, low: false } } as any));
  assert.equal(shownUnseen(null), null);
  assert.equal(shownUnseen({} as any), null);
});

test('unseen: after a reset there is no real figure and no residual', () => {
  const times: CostPoint[] = [[NOW - 10 * HOUR, 0]];
  const calib: CalibPoint[] = [];
  for (let k = 0; k < 5; k++) {
    const t = NOW - 7 * HOUR - k * 6 * HOUR;
    times.push([t - HOUR, 10]);
    calib.push({ t, kind: 'auto', week: null, five: { pct: 50 + k, resetsAt: t - 1 + HOUR } });
  }
  times.push([NOW - 2 * 24 * HOUR, 0]);
  const Q = estimateQuota({ times, calib, now: NOW });
  assert.equal(Q.five!.realPct, null);
  assert.equal(Q.five!.unseen, null);
});

test('unseen: median-based budget, livePct and daysLeft are unchanged by it', () => {
  // Weekly points, one in each of 5 past weeks; hourly usage since the latest figure.
  const locals = [800, 3000, 3000, 3000, 3000];
  const times: CostPoint[] = [];
  const calib: CalibPoint[] = [];
  locals.forEach((L, k) => {
    const t = NOW - 3 * HOUR - k * WEEK;
    const start = t - (3 * WEEK) / 4;
    for (let j = 0; j < 20; j++) times.push([start + ((j + 0.5) * (3 * WEEK)) / 4 / 20, L / 20]);
    calib.push({ t, kind: 'auto', week: { pct: (100 * (L + 400)) / 4000, resetsAt: t + WEEK / 4 }, five: null });
  });
  times.push([NOW - 5 * WEEK, 0], [NOW - 2 * HOUR, 40]); // 40 spent since the latest figure
  const Q = estimateQuota({ times, calib, now: NOW, midnight: NOW - 6 * HOUR });
  const w = Q.week!;
  const ests = locals.map((L) => L / ((L + 400) / 4000)).sort((a, b) => a - b);
  close(w.budget!, ests[2], 'budget is the median of the per-point estimates');
  close(w.livePct!, w.realPct! + (100 * 40) / ests[2], 'live % = real + usage since / budget');
  close(w.todayPct!, (100 * 40) / ests[2], 'today');
  const perDay = (100 * times.filter((x) => x[0] > NOW - WEEK && x[0] <= NOW).reduce((sum, x) => sum + x[1], 0)) / ests[2] / 7;
  close(w.daysLeft!, (100 - w.livePct!) / perDay, 'days left');
  assert.ok(w.unseen, 'and the residual is there as well');
});
