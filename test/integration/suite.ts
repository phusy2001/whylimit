// Runs INSIDE a real VS Code (see run.ts). VS Code calls run(); a rejected promise fails the run.
// Checks: the extension activates, its commands exist, the panel renders from real data on the
// background thread, and the status bar gets a text. Results also go to WHYLIMIT_IT_RESULT (JSON).

import * as vscode from 'vscode';
import * as fs from 'fs';
import pkg from '../../package.json';
import { costMode } from '../../src/costmode';

async function run() {
  const results: { name: string; ok: boolean; error?: string }[] = [];
  const check = async (name: string, fn: () => Promise<void>) => {
    try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: String((e && (e as Error).stack) || e) }); }
  };
  const assert = (cond: unknown, msg: string): void => { if (!cond) throw new Error(msg); };

  let api: any = null;
  await check('extension activates', async () => {
    const ext = vscode.extensions.getExtension(`${pkg.publisher}.${pkg.name}`);
    assert(ext, `${pkg.publisher}.${pkg.name} not found`);
    api = (await ext!.activate())._test;
    assert(api, 'no test API returned');
  });
  await check('commands are registered', async () => {
    const all = await vscode.commands.getCommands(true);
    for (const c of ['whylimit.open', 'whylimit.calibrate', 'whylimit.handoff', 'whylimit.export', 'whylimit.guardOn', 'whylimit.guardOff', 'whylimit.keepHistory']) {
      assert(all.includes(c), `missing command ${c}`);
    }
  });
  await check('panel renders on the background thread', async () => {
    await vscode.commands.executeCommand('whylimit.open');
    await api.render();
    const h = api.html();
    const { version } = pkg;
    assert(h.includes(`WhyLimit ${version}`), 'panel footer with version not found; got: ' + h.replace(/<style>[^]*?<\/style>/, '').replace(/<script>[^]*?<\/script>/, '').slice(0, 600));
    assert(!/<pre>(Error|TypeError|ReferenceError)/.test(h), 'panel shows an error');
    assert(api.usesWorker(), 'analysis did not run on the worker thread');
  });
  await check('first run: English by default, welcome data available', async () => {
    assert(api.html().includes('All projects'), 'panel is not in English with a fresh profile');
    const w = await api.engine('welcome', { extraDirs: [] });
    assert(w && typeof w.sessions === 'number' && w.retention && w.retention.days > 0, 'unexpected welcome data: ' + JSON.stringify(w));
  });
  // The format checks run on the worker thread and cross it as plain data. Real history can't be made to misbehave
  // here, so the warnings are checked on a hand-made analysis (formatIssues is pure over it) plus the real report's shape.
  await check('format warnings: each new issue is raised on the worker thread', async () => {
    const issues: string[] = await api.engine('formatIssues', {
      format: { assistant: 0, usable: 0, version: '2.1.334', unknownKeys: { new_key: 2 }, nonStandardSpeed: 1 },
      priceFallback: { cost: 5, share: 0.5, models: ['claude-x'] },
      reconcile: { sessions: 5, theirCost: 10, ourCost: 5, tokenGap: 0, costGap: 0.5, worst: [['claude-x', 5]] },
      unknownCost: { sessions: 1, models: ['claude-x'] },
    });
    for (const k of ['priceFallback', 'reconcileCost', 'unknownCost']) assert(issues.includes(k), `missing ${k} in ${JSON.stringify(issues)}`);
    assert(!issues.includes('reconcileTokens'), 'a cost gap with matching tokens is not a token problem');
    const clean: string[] = await api.engine('formatIssues', { format: { assistant: 100, usable: 100 }, priceFallback: { cost: 0, share: 0, models: [] }, reconcile: { sessions: 5, theirCost: 10, ourCost: 10, tokenGap: 0.01, costGap: 0.01, worst: [] }, unknownCost: { sessions: 0, models: [] } });
    assert(!['priceFallback', 'reconcileCost', 'reconcileTokens', 'unknownCost'].some((k) => clean.includes(k)), `unexpected ${JSON.stringify(clean)}`);
  });
  await check('format warnings: the real report carries the Claude Code version and a reconciliation', async () => {
    const c = await api.engine('compute', { workspace: '', projectName: '', scope: 'all', days: 7, extraDirs: [], warnK: 0, alertK: 0, routineSkills: [] }, {});
    assert(Array.isArray(c.rep.formatIssues), 'no formatIssues on the report');
    assert(c.rep.formatInfo && typeof c.rep.formatInfo.version === 'string' && Array.isArray(c.rep.formatInfo.keys), 'no formatInfo on the report');
    assert(c.R.reconcile === null || (c.R.reconcile.sessions > 0 && Number.isFinite(c.R.reconcile.costGap)), 'malformed reconciliation');
    assert(c.R.priceFallback && Number.isFinite(c.R.priceFallback.share), 'no fallback share');
  });
  // With the fixture home (CI), the data is known: the panel must show it, not the empty or first-run page.
  if (process.env.WHYLIMIT_IT_FIXTURE) await check(`fixture ${process.env.WHYLIMIT_IT_FIXTURE}: panel shows its usage`, async () => {
    const h = api.html();
    const visible = h.replace(/<style>[^]*?<\/style>/g, '').replace(/<script>[^]*?<\/script>/g, '');
    assert(h.includes('data-panel="overview"'), 'overview tab not rendered; got: ' + visible.slice(0, 600));
    assert(!visible.includes('No usage found'), 'panel says there is no usage');
    assert(!/undefined|NaN|\[object Object\]/.test(visible), 'panel shows undefined/NaN');
  });
  // The quota block (whatever the real home holds) must render cleanly. The real calibration points cannot be set from
  // here, but engine calls take them as an argument: four manual points at the same moment whose real % differ, so the
  // 75th-percentile budget is far above the latest point's own, give a residual whenever history covers the last 7 days.
  await check('quota block renders without undefined/NaN', async () => {
    const h = api.html();
    const m = h.replace(/<style>[^]*?<\/style>/g, '').replace(/<script>[^]*?<\/script>/g, '').match(/<h2>[^<]*<\/h2>[^]*?id="cal"/);
    assert(m, 'no quota section in the panel');
    assert(!/undefined|NaN|\[object Object\]|Infinity/.test(m![0]), 'quota section shows undefined/NaN: ' + m![0].slice(0, 600));
  });
  await check('unseen usage: calibration points through the worker thread', async () => {
    const cfg = { workspace: '', projectName: '', scope: 'all', days: 7, extraDirs: [], warnK: 0, alertK: 0, routineSkills: [] };
    const now = Date.now();
    const pt = (i: number, pct: number) => ({ t: now - 10 + i, kind: 'manual', five: null, week: { pct, resetsAt: null } });
    const calib = [pt(0, 10), pt(1, 10), pt(2, 10), pt(3, 40)];
    const c = await api.engine('compute', cfg, { calib });
    const w = c.rep.quota && c.rep.quota.week;
    assert(w, 'no weekly quota from the manual points');
    if (w.unseen) { // history covered the window: 30 of the 40 points are unexplained (a quarter is local)
      assert(Number.isFinite(w.unseen.pct) && w.unseen.pct >= 0 && w.unseen.share >= 0 && w.unseen.share <= 1, 'bad unseen ' + JSON.stringify(w.unseen));
      assert(w.unseen.pct > 29 && w.unseen.pct < 31, 'unexpected unseen ' + JSON.stringify(w.unseen));
      const s = await api.engine('status', cfg, { calib });
      assert(s.Q && s.Q.week && s.Q.week.unseen, 'status has no unseen');
    } else assert(w.livePct === 40 && w.budget === undefined, 'no residual only when history does not cover 7 days (the fixture home is short): ' + JSON.stringify(w));
  });
  // The cost label must match the kind of home this runs on (CI's fixture home: signed in with a cached quota; the
  // real home may be anything), and be clean. The mode comes from the same engine data the panel was built from.
  await check('panel labels costs for the kind of user this home is', async () => {
    const c = await api.engine('compute', { workspace: '', projectName: '', scope: 'all', days: 7, extraDirs: [], warnK: 0, alertK: 0, routineSkills: [] }, {});
    const mode = costMode(c.rep.signedIn, c.rep.quota);
    if (process.env.WHYLIMIT_IT_FIXTURE) assert(mode === 'quota', `fixture home is signed in with a cached quota, got mode ${mode}`);
    const label = { quota: 'API-price equivalent', equivalent: 'API-price equivalent', api: 'Estimated API cost' }[mode as 'quota' | 'equivalent' | 'api'];
    const h = api.html();
    const visible = h.replace(/<style>[^]*?<\/style>/g, '').replace(/<script>[^]*?<\/script>/g, '');
    assert(visible.includes(`<b>${label}</b>`), `mode ${mode}: label "${label}" not in the panel`);
    const other = mode === 'api' ? 'API-price equivalent' : 'Estimated API cost';
    assert(!visible.includes(`<b>${other}</b>`), `mode ${mode}: the other mode's label is shown`);
    if (mode === 'quota') assert(/Your limits: /.test(visible), 'live quota but no quota headline');
    else assert(!/Your limits: /.test(visible), 'quota headline without a live quota');
    // Only the parts WhyLimit writes: the real home's own command text may legitimately contain such words.
    const mine = (visible.match(/<p class="muted small2 costnote"[^]*?<\/p>/) || [''])[0] + (visible.match(/<div class="big">Your limits:[^]*?<\/div>/) || [''])[0];
    assert(mine.length > 0, 'no cost note found');
    assert(!/undefined|NaN|\[object Object\]|Infinity/.test(mine), 'cost note shows undefined/NaN: ' + mine);
  });
  await check('status bar gets a text', async () => {
    await api.updateStatus();
    assert(/WhyLimit|k/.test(api.statusText() || ''), `unexpected status text: ${api.statusText()}`);
  });

  // Stop the background thread so this VS Code instance can close when the suite ends.
  if (api) api.shutdown();
  if (process.env.WHYLIMIT_IT_RESULT) fs.writeFileSync(process.env.WHYLIMIT_IT_RESULT, JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : '\n' + r.error}`);
  if (failed.length) throw new Error(`${failed.length} integration check(s) failed`);
}

export { run };
