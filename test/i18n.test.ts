// Vietnamese and English must stay in step: same keys at every level, same kind of value.
// `Texts` (src/i18n/texts.ts) already makes the compiler check this for both languages; this test checks the
// real objects at runtime too, since the `action` and `metric` tables are built with casts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { vi, en } = require('../src/i18n') as typeof import('../src/i18n');

const kind = (v: unknown) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);

/** Every key path in `a` that `b` lacks or holds as a different kind of value. */
function diff(a: Record<string, any>, b: Record<string, any>, prefix = ''): string[] {
  const out: string[] = [];
  for (const k of Object.keys(a)) {
    const p = prefix + k;
    if (!(k in b)) { out.push(`${p} (missing)`); continue; }
    if (kind(a[k]) !== kind(b[k])) { out.push(`${p} (${kind(a[k])} vs ${kind(b[k])})`); continue; }
    if (kind(a[k]) === 'object') out.push(...diff(a[k], b[k], p + '.'));
  }
  return out;
}

test('every Vietnamese key exists in English, with the same kind of value', () => {
  assert.deepEqual(diff(vi, en), []);
});

test('every English key exists in Vietnamese, with the same kind of value', () => {
  assert.deepEqual(diff(en, vi), []);
});

test('get() picks the language and falls back to Vietnamese', () => {
  const I = require('../src/i18n') as typeof import('../src/i18n');
  assert.equal(I.get('en'), en);
  assert.equal(I.get('vi'), vi);
  assert.equal(I.get('xx'), vi);
});

// The texts the panel only reaches in rare situations: every variant, in both languages, with no holes.
const HOLES = /undefined|NaN|\[object|Infinity/;
const live = (o: object) => ({ livePct: 40, realPct: 30, estimated: true, fetchedAt: Date.now() - 3600e3, resetsAt: Date.now() + 2 * 3600e3, budget: 10, daysLeft: null, ...o }) as any;

test('quota texts: real, estimated and fresh-window figures; the weekly pace in every state', () => {
  for (const t of [vi, en]) {
    const texts = [
      t.fiveOn(live({ realPct: null })), t.fiveOn(live({})), t.fiveOn(live({ estimated: false })),
      t.quotaOn(live({ estimated: false })), t.quotaOn(live({})), t.quotaOn(live({ realPct: null, resetsAt: null })),
      t.quotaOn(live({ daysLeft: 0 })), t.quotaOn(live({ daysLeft: 400 })), t.quotaOn(live({ daysLeft: 1.5, resetsAt: Date.now() + 9 * 864e5 })),
      t.pace({ todayPct: 20, safePct: 14 } as any), t.pace({ todayPct: 5, safePct: 14 } as any),
      t.quotaSpread({ n: 4, spread: 3.2 }), t.quotaFew(2), t.quotaStale(6),
    ];
    for (const s of texts) { assert.ok(s.length > 5); assert.doesNotMatch(s, HOLES, s); }
  }
});

test('every action has a title and a body, in both languages', () => {
  const { actionText } = require('../src/i18n') as typeof import('../src/i18n');
  const items: import('../src/types').ActionItem[] = [
    { id: 'compact', saving: 12, auto: { n: 3, preK: 210 }, warnK: 100, copy: '/compact' }, { id: 'compact', saving: 12, auto: null, warnK: 100, copy: '/compact' },
    { id: 'bash', share: 14, copy: 'x' }, { id: 'read', share: 9, copy: 'x' }, { id: 'assistant', share: 30, copy: 'x' },
    { id: 'baseline', k: 40, copy: 'x' }, { id: 'mcp', server: 'github', share: 4, copy: 'x' },
    { id: 'fresh', share: 25 }, { id: 'agent', share: 22 },
    { id: 'model', share: 30, ref: 'Sonnet', copy: 'x' }, { id: 'model', share: 30, ref: null, copy: 'x' },
    { id: 'routine', share: 25, saving: 10, ref: 'Sonnet', big: ['Opus'], copy: 'x' }, { id: 'routine', share: 25, saving: 10, ref: null, big: [], copy: 'x' },
  ];
  for (const t of [vi, en]) {
    for (const a of items) {
      const d = actionText(t, a);
      assert.ok(d.t.length > 3 && d.b.length > 3, `${t.lang} ${a.id}`);
      assert.doesNotMatch(d.t + d.b, HOLES, `${t.lang} ${a.id}: ${d.t} ${d.b}`);
    }
  }
});

test('plain texts are never empty', () => {
  const walk = (o: Record<string, any>, p = ''): string[] => Object.entries(o).flatMap(([k, v]) =>
    typeof v === 'string' ? (v.trim() ? [] : [p + k]) : v && typeof v === 'object' && !Array.isArray(v) ? walk(v, p + k + '.') : []);
  assert.deepEqual(walk(vi), []);
  assert.deepEqual(walk(en), []);
});
