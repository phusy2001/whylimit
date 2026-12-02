// What the cost-derived figures mean: pure helpers, then end to end (fake home -> engine.compute/status -> panel HTML,
// Markdown export) in every language, for the three kinds of user: signed in with a live quota, signed in without one
// yet, and an API key (no Claude account), with and without the match note against Claude Code's own estimate.
import { setup, session, claudeJson, HOUR } from './fixtures';
import * as fs from 'fs';
import * as path from 'path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Config, PanelData, Quota } from '../src/types';
const home = setup(); // must run before WhyLimit modules are loaded

const NOW = Date.now();
const projects = path.join(home, '.claude', 'projects');
const engine = require('../src/engine') as typeof import('../src/engine');
const I = require('../src/i18n') as typeof import('../src/i18n');
const { html, markdown } = require('../src/render') as typeof import('../src/render');
const { costMode, reconcileNote, costParts, quotaHeadline } = require('../src/costmode') as typeof import('../src/costmode');

const live = (pct: number) => ({ livePct: pct }) as never;
const Q = (five?: number, week?: number) => ({ five: five == null ? null : live(five), week: week == null ? null : live(week) }) as Partial<Quota>;

// ---------------------------------------------------------------- pure helpers
test('costMode: signed in with a live quota, signed in without, and no account', () => {
  assert.equal(costMode(true, Q(40)), 'quota');
  assert.equal(costMode(true, Q(undefined, 12)), 'quota');
  assert.equal(costMode(true, Q()), 'equivalent');
  assert.equal(costMode(true, null), 'equivalent');
  assert.equal(costMode(true, undefined), 'equivalent');
  assert.equal(costMode(false, Q()), 'api');
  assert.equal(costMode(false, null), 'api');
  assert.equal(costMode(false, Q(40)), 'api', 'no account means no plan limits, whatever is cached');
  assert.equal(costMode(null, Q(40)), 'quota', 'unknown sign-in counts as signed in');
  assert.equal(costMode(undefined, Q()), 'equivalent');
  assert.equal(costMode(true, { five: { livePct: undefined } as never, week: null }), 'equivalent', 'a window without a live figure is not live');
});

test('reconcileNote: needs 3 sessions and a gap under 15%; N is the rounded gap', () => {
  const note = (x: { sessions: number; costGap: number; theirCost: number; tokenGap?: number }) => reconcileNote({ tokenGap: 0, ...x });
  assert.equal(reconcileNote(null), null);
  assert.equal(reconcileNote(undefined), null);
  assert.equal(note({ sessions: 2, costGap: 0.01, theirCost: 5 }), null, 'too few sessions');
  assert.equal(note({ sessions: 0, costGap: 0, theirCost: 5 }), null);
  assert.equal(note({ sessions: 3, costGap: 0, theirCost: 5 }), 0);
  assert.equal(note({ sessions: 3, costGap: 0.07, theirCost: 5 }), 7);
  assert.equal(note({ sessions: 9, costGap: 0.144, theirCost: 5 }), 14);
  assert.equal(note({ sessions: 9, costGap: 0.1499, theirCost: 5 }), 15, 'rounds up to 15 but is still under the limit');
  assert.equal(note({ sessions: 9, costGap: 0.15, theirCost: 5 }), null, 'boundary: 0.15 is not within');
  assert.equal(note({ sessions: 9, costGap: 0.4, theirCost: 5 }), null);
  assert.equal(note({ sessions: 9, costGap: 0.02, theirCost: 0.5 }), null, 'too little spend to compare (same minimum as the warnings)');
  assert.equal(note({ sessions: 9, costGap: 0.02, theirCost: 1 }), 2, 'boundary: $1 is enough');
  assert.equal(note({ sessions: 9, costGap: -0.05, theirCost: 5 }), 5, 'sign does not matter');
  assert.equal(note({ sessions: 9, costGap: NaN, theirCost: 5 }), null);
  assert.equal(note({ sessions: 9, costGap: 0.02, theirCost: 5, tokenGap: 0.149 }), 2, 'a small token gap is fine');
  assert.equal(note({ sessions: 9, costGap: 0.02, theirCost: 5, tokenGap: 0.15 }), null, 'tokens off by the warning limit: the cost gap says nothing about prices');
  assert.equal(note({ sessions: 9, costGap: 0.02, theirCost: 5, tokenGap: 0.6 }), null);
  assert.equal(note({ sessions: 9, costGap: 0.02, theirCost: 5, tokenGap: NaN }), null);
});

test('costParts / quotaHeadline: per mode, in every language, match note for API keys only', () => {
  for (const t of Object.values(I.LANGS)) {
    const q = costParts({ signedIn: true, quota: Q(40, 10) as Quota, costGapPct: 5 }, t);
    assert.equal(q.mode, 'quota'); assert.equal(q.label, t.costLabel.quota); assert.equal(q.tip, t.costTip.equivalent); assert.equal(q.match, '', 'no match note for subscriptions');
    const e = costParts({ signedIn: true, quota: Q() as Quota }, t);
    assert.equal(e.label, t.costLabel.equivalent); assert.equal(e.match, '');
    const a = costParts({ signedIn: false, quota: Q() as Quota, costGapPct: 5 }, t);
    assert.equal(a.label, t.costLabel.api); assert.equal(a.tip, t.costTip.api); assert.equal(a.match, t.costMatch(5)); assert.match(a.match, /\b5\b/);
    assert.equal(costParts({ signedIn: false, quota: Q() as Quota, costGapPct: null }, t).match, '');
    assert.equal(costParts({ signedIn: false, quota: Q() as Quota }, t).match, '');
    assert.notEqual(t.costLabel.api, t.costLabel.equivalent, `${t.lang}: the two labels differ`);
    assert.match(quotaHeadline({ signedIn: true, quota: Q(40, 10) as Quota }, t), /40.*10/);
    assert.match(quotaHeadline({ signedIn: true, quota: Q(undefined, 10) as Quota }, t), /10/);
    assert.equal(quotaHeadline({ signedIn: true, quota: Q() as Quota }, t), '');
    assert.equal(quotaHeadline({ signedIn: false, quota: Q(40) as Quota }, t), '');
    for (const s of [q.label, q.tip, a.label, a.tip, a.match, quotaHeadline({ signedIn: true, quota: Q(40, 10) as Quota }, t)]) assert.doesNotMatch(s, BAD, t.lang);
  }
});

// ---------------------------------------------------------------- end to end
const conf: Config = { workspace: '', projectName: '', scope: 'all', days: 7, extraDirs: [], warnK: 0, alertK: 0, routineSkills: [] };
const BAD = /undefined|NaN|\[object Object\]|Infinity/;
const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[ch]);
const visible = (h: string) => h.replace(/<style>[^]*?<\/style>/g, '').replace(/<script>[^]*?<\/script>/g, '');
const prices = { 'claude-sonnet-test': { inputTokens: 3, outputTokens: 15, promptCacheWriteTokens: 4, promptCacheWrite1hTokens: 6, promptCacheReadTokens: 0.3 } };
const util = () => ({ fetchedAt: NOW - HOUR, five: { utilization: 42, resets_at: new Date(NOW + 2 * HOUR).toISOString() }, week: { utilization: 17, resets_at: new Date(NOW + 3 * 24 * HOUR).toISOString() } });

let round = 0;
/** `n` sessions, each with Claude Code's own cost = `k` x ours (k = 0: no cost-state record). Replaces earlier transcripts. */
function setupHome(opts: { signedIn: boolean; quota: boolean; sessions?: number; k?: number }) {
  fs.rmSync(projects, { recursive: true, force: true });
  round++;
  const out = 200000, ours = (out * 15) / 1e6;
  for (let i = 0; i < (opts.sessions ?? 3); i++) {
    const s = session(projects, `-Users-me-role${round}`, `r${round}s${i}`);
    s.reply(NOW - (i + 1) * HOUR, { out });
    if (opts.k) s.costState({ models: { 'claude-sonnet-test': { out, cost: ours * opts.k } } });
    s.save();
  }
  claudeJson(home, { prices, util: opts.quota ? util() : null, projects: { '/x': {} }, signedIn: opts.signedIn });
}
function run(t = I.en) {
  const c = engine.compute(conf, {});
  const data: PanelData = { ...c, state: { ...c.state, guard: { installed: false, count: 0 }, session: null } };
  const page = html({ ...data, t, scope: 'all' });
  const md = markdown({ rep: c.rep, t, days: 7, scopeLabel: 'all', showTitles: false });
  return { c, page, md, text: visible(page) };
}
const noHoles = (t: { lang: string }, r: { text: string; md: string }) => { assert.doesNotMatch(r.text, BAD, `${t.lang}: panel`); assert.doesNotMatch(r.md, BAD, `${t.lang}: export`); };

test('signed in with a live quota: the quota is the headline, costs are an API-price equivalent', () => {
  setupHome({ signedIn: true, quota: true });
  const status = engine.status(conf, {});
  assert.equal(costMode(status.signedIn, status.Q), 'quota', 'the status bar sees the same mode');
  for (const t of Object.values(I.LANGS)) {
    const r = run(t);
    assert.equal(r.c.rep.signedIn, true);
    const head = t.quotaHeadline(r.c.rep.quota!.five as never, r.c.rep.quota!.week as never);
    const f5 = Math.round((r.c.rep.quota!.five as { livePct: number }).livePct);
    assert.ok(head.includes(String(f5)) && head.includes('17'), `${t.lang}: ${head}`); // the live figure: the real 42% plus usage since
    const iHead = r.page.indexOf(`<div class="big">${esc(head)}</div>`), iVerdict = r.page.indexOf('<div class="big">', r.page.indexOf('data-panel="overview"') + 30);
    assert.ok(iHead > 0, `${t.lang}: headline in the panel`);
    assert.ok(r.page.indexOf('data-panel="overview"') < iHead && iHead <= iVerdict, `${t.lang}: first thing in the overview`);
    assert.ok(r.page.includes(`<b>${esc(t.costLabel.quota)}</b> · ${esc(t.costTip.equivalent)}</p>`), `${t.lang}: label and footnote`);
    assert.ok(r.page.includes(`title="${esc(t.costTip.equivalent)}"`), `${t.lang}: tooltip`);
    assert.ok(!r.page.includes(esc(t.costLabel.api)) || t.costLabel.api === t.costLabel.quota, `${t.lang}: not the API-key label`);
    assert.ok(!r.page.includes(esc(t.quotaOff)), `${t.lang}: no "no figures" hint`);
    assert.ok(r.md.includes(`**${head}**`), `${t.lang}: export headline`);
    assert.ok(r.md.indexOf(head) < r.md.indexOf(t.costLabel.quota), `${t.lang}: headline before the label`);
    assert.ok(r.md.includes(t.costTip.equivalent), `${t.lang}: export footnote`);
    noHoles(t, r);
  }
  assert.match(run().page, /Your limits: 5-hour \d+% · weekly 17%/);
  assert.match(run().page, /API-price equivalent/);
});

test('signed in without quota data yet: API-price equivalent plus the hint to get quota data', () => {
  setupHome({ signedIn: true, quota: false, k: 1.02 });
  const status = engine.status(conf, {});
  assert.equal(costMode(status.signedIn, status.Q), 'equivalent');
  for (const t of Object.values(I.LANGS)) {
    const r = run(t);
    assert.ok(r.page.includes(`<b>${esc(t.costLabel.equivalent)}</b> · ${esc(t.costTip.equivalent)}</p>`), `${t.lang}: label`);
    assert.ok(r.page.includes(esc(t.quotaOff)), `${t.lang}: hint kept`);
    assert.ok(!r.page.includes(esc(t.quotaApiKey)), `${t.lang}: not the API-key text`);
    assert.ok(!r.page.includes(esc(t.costMatch(2))), `${t.lang}: no match note for a subscription`);
    assert.ok(!r.page.includes(esc(t.quotaHeadline({ livePct: 1 } as never, null))), `${t.lang}: no quota headline`);
    assert.ok(r.md.includes(t.costLabel.equivalent) && !r.md.includes(`**${t.quotaHeadline({ livePct: 1 } as never, null).slice(0, 6)}`), `${t.lang}: export`);
    noHoles(t, r);
  }
  assert.match(run().page, /No limit figures yet/);
});

test('API key: "estimated API cost" is the headline; the match note only with enough sessions and a gap under 15%', () => {
  setupHome({ signedIn: false, quota: false, sessions: 3, k: 1.07 }); // Claude Code's cost is 7% above ours: a gap of 6.5%, shown as 7
  const status = engine.status(conf, {});
  assert.equal(costMode(status.signedIn, status.Q), 'api');
  for (const t of Object.values(I.LANGS)) {
    const r = run(t);
    assert.equal(r.c.rep.costGapPct, 7);
    const note = t.costMatch(7);
    assert.ok(r.page.includes(`<b>${esc(t.costLabel.api)}</b> · ${esc(t.costTip.api)} ${esc(note)}</p>`), `${t.lang}: label, footnote and note`);
    assert.match(note, /\b7\b/);
    assert.ok(r.md.includes(`${t.costLabel.api}: ${t.costTip.api} ${note}`), `${t.lang}: export`);
    assert.ok(r.page.includes(esc(t.quotaApiKey)), `${t.lang}: API-key explanation kept`);
    noHoles(t, r);
  }
  assert.match(run().page, /Estimated API cost<\/b> · Estimated from local transcripts at API prices\./);
  assert.match(run().page, /Within 7% of Claude Code&#39;s own estimate\./);

  const none = (label: string) => {
    const r = run(); const rep = r.c.rep;
    assert.equal(rep.costGapPct ?? null, null, label);
    assert.ok(r.page.includes(`<b>${esc(I.en.costLabel.api)}</b>`), `${label}: still labelled`);
    assert.doesNotMatch(r.page + r.md, /Within \d+%/, label);
    noHoles(I.en, r);
  };
  setupHome({ signedIn: false, quota: false, sessions: 3, k: 1.3 }); none('gap of 23%');
  setupHome({ signedIn: false, quota: false, sessions: 2, k: 1.02 }); none('two sessions');
  setupHome({ signedIn: false, quota: false, sessions: 3, k: 0 }); none('no cost-state at all');
});
