// Runs INSIDE a real VS Code (see run.ts). VS Code calls run(); a rejected promise fails the run.
// Checks: the extension activates, its commands exist, the panel renders from real data on the
// background thread, and the status bar gets a text. Results also go to WHYLIMIT_IT_RESULT (JSON).

import * as vscode from 'vscode';
import * as fs from 'fs';
import pkg from '../../package.json';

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
