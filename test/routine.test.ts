// Simple, repetitive work: a skill decides when one is attributed; otherwise the session's shape decides.

import { setup, session, claudeJson, HOUR } from './fixtures';
import * as path from 'path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const home = setup(); // must run before WhyLimit modules are loaded

const NOW = Date.now();
const projects = path.join(home, '.claude', 'projects');
const P = '-Users-me-notes';
claudeJson(home, { prices: { 'claude-opus-test': { inputTokens: 5, outputTokens: 25, promptCacheWriteTokens: 6, promptCacheWrite1hTokens: 10, promptCacheReadTokens: 0.5 }, 'claude-sonnet-test': { inputTokens: 3, outputTokens: 15, promptCacheWriteTokens: 4, promptCacheWrite1hTokens: 6, promptCacheReadTokens: 0.3 } } });
const t0 = NOW - 2 * HOUR;
const opus = { model: 'claude-opus-test' };

// Short quick session, no skill → simple.
session(projects, P, 'short').reply(t0, { ...opus, write: 20000 }).reply(t0 + 60e3, { ...opus, read: 20000, write: 500 }).save();
// Long session that keeps growing → not simple.
const long = session(projects, P, 'long');
for (let i = 0; i < 12; i++) long.reply(t0 + 600e3 + i * 60e3, { ...opus, read: 20000 + i * 20000, write: 20000 });
long.save();
// Short session but a skill NOT on the list → not simple (the skill decides).
session(projects, P, 'other-skill').reply(t0 + 3600e3, { ...opus, write: 20000, skill: 'my-skill' }).save();
// Skill on the list, in a long session → routine through the skill.
const sk = session(projects, P, 'skilled');
for (let i = 0; i < 12; i++) sk.reply(t0 + 5000e3 + i * 60e3, { ...opus, read: 20000 + i * 20000, write: 20000, skill: 'commit' });
sk.save();

const a = require('../src/analyzer') as typeof import('../src/analyzer');

test('routine: skills decide when attributed, session shape otherwise', () => {
  const R = a.analyze({ days: 7 });
  assert.ok(R.routine.simpleCost > 0, 'the short, skill-less session counts as simple');
  assert.ok(R.routine.bySkill.commit > 0, 'the listed skill counts');
  assert.equal(R.routine.bySkill['my-skill'], undefined, 'an unlisted skill never counts');
  const only = a.analyze({ days: 7, routineSkills: [] });
  assert.equal(only.routine.bySkill.commit, undefined);
  assert.ok(Math.abs(only.routine.cost - only.routine.simpleCost) < 1e-9, 'with no listed skills only the shape-based work is left');
  assert.ok(only.routine.simpleCost < only.total * 0.5, 'a long or skilled session is not simple');
  assert.ok(only.routine.saving > 0 && only.routine.bigCost > 0, 'Opus work in simple sessions yields a Sonnet saving');
});

test('expensive vs. lighter model: decided by the price table, named from the data', () => {
  const R = a.analyze({ days: 7 });
  assert.equal(R.tier!.ref, 'Sonnet', 'the cheaper of the two mainstream models is the reference');
  assert.deepEqual(R.tier!.big, ['Opus']);
  assert.ok(R.bigCost > 0 && R.bigCost === R.total, 'every request in this fixture ran on the pricier model');
  assert.ok(R.tier!.ratio > 1.3 && R.tier!.ratio < 2, `measured price ratio, got ${R.tier!.ratio}`);
  const I = require('../src/i18n') as typeof import('../src/i18n'); const { buildReport } = require('../src/report') as typeof import('../src/report');
  const rep = buildReport(R, null, {});
  assert.match(I.vi.metric.bigModel.desc(50, rep.metrics.find((m) => m.id === 'bigModel')), /Opus, đắt hơn Sonnet khoảng 1,\d lần/);
  assert.match(I.en.action.model({ id: 'model', share: 50, ref: 'Sonnet', copy: '/model' }).b, /switch to Sonnet/);
  assert.match(I.en.action.model({ id: 'model', share: 50, ref: null, copy: '/model' }).b, /switch to a lighter model/, 'no model name in the data: generic wording');
});
