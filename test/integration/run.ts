// Integration test in a real VS Code. It starts a separate VS Code instance with a temporary profile and no other
// extensions, loads WhyLimit from this folder, runs suite.ts (bundled) inside it, and closes it. Your normal VS Code
// profile, settings and extensions are not touched.
//
//   npm run test:integration                                  VS Code installed here, your real ~/.claude (read-only)
//   VSCODE_PATH=/path/to/code-executable npm run test:integration   another install
//   WHYLIMIT_IT_VSCODE=stable|1.85.0|insiders npm run test:integration   download that VS Code (cached in .vscode-test/)
//   WHYLIMIT_IT_HOME=fixture npm run test:integration         a temporary home holding the newest test/fixtures/ folder
//
// With CI set (GitHub Actions does), the defaults become: download stable VS Code when none is installed, and the
// fixture home, since a runner has no Claude Code data. On Linux without a display, run it under `xvfb-run -a`.

import { spawn } from 'child_process';
import * as esbuild from 'esbuild';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { fixtureVersions, installFixture } from '../fixture-home';
const root = path.resolve(__dirname, '..', '..');
const CI = !!process.env.CI;

/** The VS Code executable: VSCODE_PATH, else a download when asked for, else a local install, else (in CI) a download. */
async function vscodeExe(): Promise<string | null> {
  if (process.env.VSCODE_PATH) return process.env.VSCODE_PATH;
  const want = process.env.WHYLIMIT_IT_VSCODE;
  if (!want) {
    const local = [
      '/Applications/Visual Studio Code.app/Contents/MacOS/Code', // macOS (newer builds)
      '/Applications/Visual Studio Code.app/Contents/MacOS/Electron', // macOS (older builds)
      '/usr/share/code/code', // Linux packages
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'Code.exe'), // Windows user install
    ].find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } });
    if (local || !CI) return local || null;
  }
  const { downloadAndUnzipVSCode } = await import('@vscode/test-electron');
  // Runners sometimes fail to reach the update server for a moment (ETIMEDOUT); try three times before giving up.
  for (let attempt = 1; ; attempt++) {
    try {
      return await downloadAndUnzipVSCode({ version: want || 'stable', cachePath: path.join(root, '.vscode-test') });
    } catch (e) {
      if (attempt >= 3) throw e;
      console.error(`Download attempt ${attempt} failed (${(e as { code?: string }).code || e}); retrying in ${10 * attempt} s.`);
      await new Promise((r) => setTimeout(r, 10e3 * attempt));
    }
  }
}

/** A temporary home holding the newest fixture folder, or null to use the real home. */
function fixtureHome(tmp: string): { home: string; folder: string } | null {
  const mode = process.env.WHYLIMIT_IT_HOME || (CI ? 'fixture' : '');
  if (mode !== 'fixture') return null;
  const folder = fixtureVersions().pop();
  if (!folder) throw new Error('no folder in test/fixtures/');
  const home = path.join(tmp, 'home');
  installFixture(home, folder);
  return { home, folder };
}

/** Ends the child: SIGTERM, then SIGKILL if it has not exited 10 seconds later. */
function stop(child: ReturnType<typeof spawn>) {
  child.kill();
  setTimeout(() => { if (child.exitCode == null && child.signalCode == null) child.kill('SIGKILL'); }, 10e3).unref();
}

async function main() {
  // A last resort for anything below that never returns (a stalled download, a VS Code that ignores its signals):
  // without it a hung run would hold a CI runner until the job's own time limit.
  setTimeout(() => { console.error('Integration run did not finish within 8 minutes.'); process.exit(1); }, 8 * 60e3).unref();
  const exe = await vscodeExe();
  if (!exe) { console.error('VS Code executable not found; set VSCODE_PATH or WHYLIMIT_IT_VSCODE=stable.'); process.exit(2); }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'whylimit-it-'));
  const result = path.join(tmp, 'result.json');
  // VS Code loads the suite as plain JavaScript, so bundle suite.ts first (vscode stays external).
  const suite = path.join(root, 'build', 'integration', 'suite.js');
  esbuild.buildSync({ entryPoints: [path.join(__dirname, 'suite.ts')], outfile: suite, bundle: true, platform: 'node', format: 'cjs', target: 'node18', external: ['vscode'], logLevel: 'error' });

  const fx = fixtureHome(tmp);
  const args = [
    '--extensionDevelopmentPath=' + root,
    '--extensionTestsPath=' + suite,
    '--user-data-dir=' + path.join(tmp, 'user-data'),
    '--extensions-dir=' + path.join(tmp, 'extensions'),
    '--disable-extensions', '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--new-window',
    // Hosted Linux runners restrict the user namespaces Chromium's sandbox needs; the test window loads only local code.
    ...(process.platform === 'linux' && CI ? ['--no-sandbox', '--disable-gpu'] : []),
  ];
  const env: NodeJS.ProcessEnv = { ...process.env, WHYLIMIT_IT_RESULT: result };
  delete env.ELECTRON_RUN_AS_NODE;
  if (fx) {
    env.HOME = fx.home; env.USERPROFILE = fx.home; // os.homedir() reads USERPROFILE on Windows
    env.WHYLIMIT_IT_FIXTURE = fx.folder;
    console.log(`Home: fixture ${fx.folder}`);
  }
  console.log(`VS Code: ${exe}`);
  const child = spawn(exe, args, { env, stdio: 'inherit' });
  let stoppedAfterResults = false;
  const timer = setTimeout(() => { console.error('Timed out after 3 minutes.'); stop(child); }, 180e3);
  // Some VS Code versions keep the test window open after the suite has finished. Once the results
  // are written, give it 20 seconds to close by itself, then close it and judge by the results.
  const poll = setInterval(() => {
    if (!fs.existsSync(result)) return;
    clearInterval(poll);
    setTimeout(() => { if (child.exitCode == null) { stoppedAfterResults = true; stop(child); } }, 20e3);
  }, 500);
  child.on('exit', (code) => {
    clearTimeout(timer); clearInterval(poll);
    let checks = [];
    try { checks = JSON.parse(fs.readFileSync(result, 'utf8')); } catch { /* suite did not get far enough */ }
    for (const r of checks) console.log(`${r.ok ? '✔' : '✖'} ${r.name}${r.ok ? '' : '\n' + r.error}`);
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows may still hold a file of the closed instance */ }
    if (stoppedAfterResults) console.log('(VS Code did not close by itself after the suite; it was closed once the results were in.)');
    const ok = (code === 0 || stoppedAfterResults) && checks.length > 0 && checks.every((r: { ok: boolean }) => r.ok);
    console.log(ok ? `Integration: ${checks.length} checks passed.` : `Integration failed (exit ${code}).`);
    process.exit(ok ? 0 : 1);
  });
}

main().catch((e) => { console.error(e); process.exit(1); });
