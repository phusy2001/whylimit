// End to end: transcripts on disk + calibration points -> engine.compute / engine.status -> the panel's HTML, the Markdown
// export and the status-bar tooltip, in every language. Real % above what local cost explains shows one extra line.
import { setup, session, claudeJson, HOUR } from './fixtures';
import * as fs from 'fs';
import * as path from 'path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CalibPoint, Config, PanelData } from '../src/types';
const home = setup(); // must run before WhyLimit modules are loaded

const NOW = Date.now();
const projects = path.join(home, '.claude', 'projects');
const engine = require('../src/engine') as typeof import('../src/engine');
const I = require('../src/i18n') as typeof import('../src/i18n');
const { html, markdown } = require('../src/render') as typeof import('../src/render');
const { shownUnseen, FIVE } = require('../src/quota') as typeof import('../src/quota');
claudeJson(home, { prices: { 'claude-sonnet-test': { inputTokens: 3, outputTokens: 15, promptCacheWriteTokens: 4, promptCacheWrite1hTokens: 6, promptCacheReadTokens: 0.3 } }, projects: { '/x': {} } });

const conf: Config = { workspace: '', projectName: '', scope: 'all', days: 7, extraDirs: [], warnK: 0, alertK: 0, routineSkills: [] };
let round = 0;
/**
 * Five 5-hour windows with `locals[k]` dollars of local cost (k = 0 is the current one), each with a real figure of
 * 100 * (local + unseen) / budget %. Replaces every earlier transcript; output tokens priced at $15 per million.
 */
function build(locals: number[], { budget = 40, unseen = 0 } = {}): CalibPoint[] {
  fs.rmSync(projects, { recursive: true, force: true });
  round++;
  const calib: CalibPoint[] = [];
  locals.forEach((L, k) => {
    const t = NOW - 60e3 - k * FIVE;
    const start = t - (3 * FIVE) / 4;
    const s = session(projects, `-Users-me-unseen${round}`, `w${k}`);
    for (let j = 0; j < 20; j++) s.reply(start + ((j + 0.5) * (3 * FIVE)) / 4 / 20, { out: Math.round((L / 20 / 15) * 1e6) });
    s.save();
    calib.push({ t, kind: 'auto', week: null, five: { pct: (100 * (L + unseen)) / budget, resetsAt: t + FIVE / 4 } });
  });
  const first = session(projects, `-Users-me-unseen${round}`, 'first'); // history that starts before the oldest window
  first.reply(NOW - 60e3 - (locals.length - 1) * FIVE - (3 * FIVE) / 4 - 2 * HOUR, { out: 1 }).save();
  return calib;
}
const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[ch]);
const visible = (h: string) => h.replace(/<style>[^]*?<\/style>/g, '').replace(/<script>[^]*?<\/script>/g, '');
const BAD = /undefined|NaN|\[object Object\]|Infinity/;

function run(calib: CalibPoint[], t = I.en) {
  const c = engine.compute(conf, { calib });
  const data: PanelData = { ...c, state: { ...c.state, guard: { installed: false, count: 0 }, session: null } };
  const page = html({ ...data, t, scope: 'all' });
  const md = markdown({ rep: c.rep, t, days: 7, scopeLabel: 'all', showTitles: false });
  return { c, page, md };
}

test('outside usage: the line appears in the panel, the export and the tooltip, in every language', () => {
  const calib = build([8, 30, 30, 30, 30], { unseen: 4 }); // real 30%, 8 of it local: about 7 points unexplained
  const status = engine.status(conf, { calib });
  const su = shownUnseen(status.Q!.five)!;
  assert.ok(su, 'status carries it');
  for (const t of Object.values(I.LANGS)) {
    const r = run(calib, t);
    const u = shownUnseen(r.c.rep.quota!.five)!;
    assert.ok(u, `${t.lang}: computed`);
    assert.ok(u.pct > 5 && u.pct < 8, `${t.lang}: about 7 points, got ${u.pct}`);
    assert.ok(u.share > 0.2 && u.share < 0.26, `${t.lang}: share ${u.share}`);
    const line = t.quotaUnseen(u, false);
    assert.match(line, /\b7\b/, `${t.lang}: the number`);
    assert.match(line, /\b2[34]%/, `${t.lang}: the share`);
    assert.ok(r.page.includes(`<p class="muted small2">${esc(line)}</p>`), `${t.lang}: in the panel`);
    assert.ok(r.md.includes(line), `${t.lang}: in the export`);
    const tip = t.status.tipUnseen(shownUnseen(status.Q!.five)!, false);
    assert.match(tip, /\b7\b/, `${t.lang}: in the tooltip`);
    for (const [where, text] of [['panel', visible(r.page)], ['export', r.md], ['tooltip', tip], ['line', line]]) assert.doesNotMatch(text, BAD, `${t.lang}: ${where}`);
    assert.doesNotMatch(line, /low confidence|信頼度は低|可信度较低|Confianza baja|tin cậy thấp/i, `${t.lang}: points agree`);
  }
  const en = run(calib).page, vi = run(calib, I.vi).page;
  assert.match(en, /Not explained by this computer/);
  assert.match(en, /claude\.ai, other computers, or estimation error/);
  assert.match(vi, /Chưa giải thích được bằng máy này/);
  assert.doesNotMatch(en, /is claude\.ai|came from claude\.ai/);
});

test('a clean dataset: real % matches local use, no line anywhere', () => {
  const calib = build([8, 30, 30, 30, 30], { unseen: 0 });
  const status = engine.status(conf, { calib });
  assert.equal(shownUnseen(status.Q!.five), null);
  for (const t of Object.values(I.LANGS)) {
    const r = run(calib, t);
    assert.ok(r.c.rep.quota!.five!.unseen, `${t.lang}: computed`);
    assert.equal(shownUnseen(r.c.rep.quota!.five), null);
    assert.ok(!r.page.includes(esc(t.quotaUnseen({ pct: 1, share: 0.1, n: 5, low: false }, false)).slice(0, 12)), `${t.lang}: no line in the panel`);
    assert.doesNotMatch(r.page + r.md, BAD);
  }
  assert.doesNotMatch(run(calib).page + run(calib).md, /Not explained by this computer/);
});

test('too few comparison points: no line', () => {
  const calib = build([8, 30, 30], { unseen: 4 });
  const r = run(calib);
  assert.ok(!r.c.rep.quota!.five!.unseen);
  assert.doesNotMatch(r.page + r.md, /Not explained by this computer/);
});

test('without any real figure there is no quota block and no line', () => {
  build([8, 30, 30, 30, 30], { unseen: 4 });
  const r = run([]);
  assert.equal(r.c.rep.quota!.five, null);
  assert.doesNotMatch(r.page + r.md, /Not explained by this computer/);
});
