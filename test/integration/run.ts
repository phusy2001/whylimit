// Integration test in the VS Code already installed on this machine (nothing is downloaded).
// It starts a separate VS Code instance with a temporary profile and no other extensions, loads
// WhyLimit from this folder, runs suite.ts (bundled) inside it, and closes it. Your normal VS Code profile,
// settings and extensions are not touched. It reads your real ~/.claude data (read-only).
//
//   npm run test:integration
//   VSCODE_PATH=/path/to/code-executable npm run test:integration   (other installs / platforms)

import { spawn } from 'child_process';
import * as esbuild from 'esbuild';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
const root = path.resolve(__dirname, '..', '..');
const candidates = [
  process.env.VSCODE_PATH,
  '/Applications/Visual Studio Code.app/Contents/MacOS/Code', // macOS (newer builds)
  '/Applications/Visual Studio Code.app/Contents/MacOS/Electron', // macOS (older builds)
  '/usr/share/code/code', // Linux packages
  path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'Code.exe'), // Windows user install
].filter((p): p is string => !!p);
const exe = candidates.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } });
if (!exe) { console.error('VS Code executable not found; set VSCODE_PATH.'); process.exit(2); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'whylimit-it-'));
const result = path.join(tmp, 'result.json');
// VS Code loads the suite as plain JavaScript, so bundle suite.ts first (vscode stays external).
const suite = path.join(root, 'build', 'integration', 'suite.js');
esbuild.buildSync({ entryPoints: [path.join(__dirname, 'suite.ts')], outfile: suite, bundle: true, platform: 'node', format: 'cjs', target: 'node18', external: ['vscode'], logLevel: 'error' });

const args = [
  '--extensionDevelopmentPath=' + root,
  '--extensionTestsPath=' + suite,
  '--user-data-dir=' + path.join(tmp, 'user-data'),
  '--extensions-dir=' + path.join(tmp, 'extensions'),
  '--disable-extensions', '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--new-window',
];
const env: NodeJS.ProcessEnv = { ...process.env, WHYLIMIT_IT_RESULT: result };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(exe, args, { env, stdio: 'inherit' });
let stoppedAfterResults = false;
const timer = setTimeout(() => { console.error('Timed out after 3 minutes.'); child.kill(); }, 180e3);
// Some VS Code versions keep the test window open after the suite has finished. Once the results
// are written, give it 20 seconds to close by itself, then close it and judge by the results.
const poll = setInterval(() => {
  if (!fs.existsSync(result)) return;
  clearInterval(poll);
  setTimeout(() => { if (child.exitCode == null) { stoppedAfterResults = true; child.kill(); } }, 20e3);
}, 500);
child.on('exit', (code) => {
  clearTimeout(timer); clearInterval(poll);
  let checks = [];
  try { checks = JSON.parse(fs.readFileSync(result, 'utf8')); } catch { /* suite did not get far enough */ }
  for (const r of checks) console.log(`${r.ok ? '✔' : '✖'} ${r.name}${r.ok ? '' : '\n' + r.error}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  if (stoppedAfterResults) console.log('(VS Code did not close by itself after the suite; it was closed once the results were in.)');
  const ok = (code === 0 || stoppedAfterResults) && checks.length > 0 && checks.every((r: { ok: boolean }) => r.ok);
  console.log(ok ? `Integration: ${checks.length} checks passed.` : `Integration failed (exit ${code}).`);
  process.exit(ok ? 0 : 1);
});
