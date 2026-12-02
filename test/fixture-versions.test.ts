// One folder per Claude Code version under test/fixtures/, each a hand-synthesized sample of what that version
// writes (transcripts, a sub-agent file, ~/.claude.json). For every folder this copies it into a temporary
// home and checks the whole path: analyze() numbers, the format check, and the engine -> report -> HTML /
// Markdown pipeline. Adding a future version = adding a folder with an expected.json:
//   { "requests": n, "sessions": n, "compactions": n, "minTotal": usd, "drivers": ["tool:Bash", ...],
//     "subagentRequests": n, "util": { "five": pct, "week": pct } }
// Timestamps in the fixtures are fixed; they are shifted so the newest one is 30 minutes old when copied.

import { setup } from './fixtures';
import { FIXTURES, fixtureVersions, installFixture } from './fixture-home';
import * as fs from 'fs';
import * as path from 'path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Config } from '../src/types';
const home = setup(); // must run before WhyLimit modules are loaded

const a = require('../src/analyzer') as typeof import('../src/analyzer');
const engine = require('../src/engine') as typeof import('../src/engine');
const { html, markdown } = require('../src/render') as typeof import('../src/render');
const { en } = require('../src/i18n') as typeof import('../src/i18n');

const versions = fixtureVersions();
const conf = (o: Partial<Config>): Config => ({ workspace: '', projectName: '', scope: 'all', days: 7, extraDirs: [], warnK: 0, alertK: 0, routineSkills: [], ...o });
const install = (folder: string) => installFixture(home, folder);

test('there is at least one fixture version, each with an expected.json', () => {
  assert.ok(versions.length >= 1);
  for (const v of versions) assert.ok(fs.existsSync(path.join(FIXTURES, v, 'expected.json')), `${v}/expected.json`);
});

for (const v of versions) {
  const expected = JSON.parse(fs.readFileSync(path.join(FIXTURES, v, 'expected.json'), 'utf8'));

  test(`${v}: analyze() reads every record kind`, () => {
    install(v);
    const R = a.analyze({ days: 7 });
    assert.ok(R.format.assistant > 0);
    assert.equal(R.format.usable, R.format.assistant, 'all assistant records are usable');
    assert.deepEqual(engine.formatIssues(R), [], 'no format issues');
    assert.equal(R.requests, expected.requests, 'streamed records of one request count once');
    assert.equal(R.sessions, expected.sessions);
    assert.equal(R.compactions, expected.compactions);
    assert.ok(R.total > 0 && R.total >= expected.minTotal && Number.isFinite(R.total));
    assert.equal(R.priceFallback.share, 0, 'every price comes from ~/.claude.json');
    assert.ok(Object.values(R.tokenType).every(Number.isFinite));
    for (const d of expected.drivers) assert.ok(R.drivers[d] && R.drivers[d].cost > 0, `driver ${d}`);
    assert.ok(R.latestBaseline && Object.keys(R.latestBaseline.parts).length > 2, 'the first-request baseline is split into parts');
    assert.ok(R.reads && Object.keys(R.reads).length > 0, 'file reads are tracked');
    const sessions = Object.values(R.sessionInfo);
    assert.ok(sessions.some((s) => s.title), 'the ai-title is read');
  });

  test(`${v}: the sub-agent file is read and its cost counted`, () => {
    install(v);
    const all = a.analyze({ days: 7 });
    const sideCost = Object.entries(all.agent).filter(([k]) => k !== 'main').reduce((s, [, c]) => s + (c as number), 0);
    assert.ok(Object.keys(all.agent).length >= 2, `main and sub-agent cost are separated: ${Object.keys(all.agent)}`);
    assert.ok(sideCost > 0);
    assert.equal(all.requests, expected.requests);
  });

  test(`${v}: the status bar sees the live session and ignores sub-agent files`, () => {
    install(v);
    const cur = a.currentContext();
    assert.ok(cur && cur.ctx > 0, 'current context size is found');
    assert.ok(!cur.file.includes(`${path.sep}subagents${path.sep}`));
    assert.equal(cur.title.length > 0, true);
  });

  test(`${v}: end to end, engine compute -> report -> HTML and Markdown`, () => {
    install(v);
    const res = engine.compute(conf({}), { applied: [], dismissed: [], calib: [] });
    assert.equal(res.R.requests, expected.requests);
    assert.ok(!res.rep.empty);
    assert.deepEqual(res.rep.formatIssues, []);
    const state = { ...res.state, guard: { installed: false, count: 0 } };
    const page = html({ ...res, state, t: en, scope: 'all' });
    const visible = page.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, '');
    const md = markdown({ rep: res.rep, t: en, days: res.days, scopeLabel: en.scopeAll, showTitles: true });
    for (const [name, text] of [['html', visible], ['markdown', md]]) {
      assert.doesNotMatch(text, /undefined|NaN|\[object Object\]/, `${name}: no holes`);
      assert.ok(text.length > 500, `${name} is not empty`);
    }
    assert.match(page, /data-panel="overview"/);
    assert.match(md, new RegExp(`## ${en.md.verdict}`));
    assert.match(md, /Fixture session title/, 'session title shown when asked for');
    const quiet = markdown({ rep: res.rep, t: en, days: res.days, scopeLabel: en.scopeAll, showTitles: false });
    assert.doesNotMatch(quiet, /Fixture session title/, 'titles hidden by default');
    if (expected.util) {
      assert.equal(res.rep.quota.five && res.rep.quota.five.realPct, expected.util.five, '~/.claude.json utilization reaches the report');
      assert.equal(res.rep.quota.week && res.rep.quota.week.realPct, expected.util.week);
    }
  });
}
