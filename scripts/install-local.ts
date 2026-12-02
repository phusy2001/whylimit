// Installs this folder into VS Code as a linked extension, in one step:
//   npm run install-local              link this folder as <publisher>.<name>-<version> and register it
//   npm run uninstall-local            remove the link and the registration
//   ... -- --dry-run                   print what would change, change nothing
//
// It does what a manual install needs: replace older links of WhyLimit, create the new link,
// update the `extensions.json` registry VS Code keeps (with a backup), and clear a stale
// "obsolete" mark that would make VS Code delete the folder. Edits to code then apply after
// Developer: Reload Window, with no reinstall. After a version bump, run it again.
//
// Other VS Code builds: VSCODE_EXTENSIONS=~/.vscode-insiders/extensions npm run install-local

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
const root = path.resolve(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));
const id = `${pkg.publisher}.${pkg.name}`;
const folder = `${id}-${pkg.version}`;
const expand = (p?: string) => (p && p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);
const extDir = path.resolve(expand(process.env.VSCODE_EXTENSIONS) || path.join(os.homedir(), '.vscode', 'extensions'));
const registry = path.join(extDir, 'extensions.json');
const obsolete = path.join(extDir, '.obsolete');
const dry = process.argv.includes('--dry-run');
const uninstall = process.argv.includes('--uninstall');

const say = (m: string) => console.log((dry ? '[dry run] ' : '') + m);
const fail = (m: string): never => { console.error('✖ ' + m); process.exit(1); };
const isLink = (p: string) => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };
const readJson = (p: string, fallback: any) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e: any) { if (e.code === 'ENOENT') return fallback; throw e; } };

if (!fs.existsSync(extDir)) fail(`VS Code extensions folder not found: ${extDir}\nStart VS Code once, or set VSCODE_EXTENSIONS.`);

// 1. Older or current links of WhyLimit. A real folder (installed from a .vsix) is left alone.
const mine = fs.readdirSync(extDir).filter((d) => d === id || d.startsWith(id + '-'));
for (const d of mine) {
  const p = path.join(extDir, d);
  if (!isLink(p)) fail(`${p} is a regular folder, probably installed from a .vsix.\nUninstall WhyLimit from the Extensions view first, then run this again.`);
  say(`remove link ${d}`);
  if (!dry) fs.unlinkSync(p);
}

// 2. The new link.
const target = path.join(extDir, folder);
if (!uninstall) {
  say(`link ${folder} -> ${root}`);
  if (!dry) fs.symlinkSync(root, target, process.platform === 'win32' ? 'junction' : 'dir');
}

// 3. The registry. Without one, VS Code finds the folder by scanning, so it is not created.
let list;
try { list = readJson(registry, null); } catch (e) { fail(`${registry} is not valid JSON (${(e as Error).message}). Nothing was registered.`); }
if (list && !Array.isArray(list)) fail(`${registry} has an unexpected format. Nothing was registered.`);
if (list) {
  const backup = `${registry}.bak-whylimit-${Date.now()}`;
  const next = list.filter((e: any) => !(e && e.identifier && String(e.identifier.id).toLowerCase() === id.toLowerCase()));
  if (!uninstall) {
    const url = pathToFileURL(target);
    next.push({
      identifier: { id },
      version: pkg.version,
      location: { $mid: 1, fsPath: target, external: url.href, path: url.pathname, scheme: 'file' },
      relativeLocation: folder,
    });
  }
  say(`back up extensions.json -> ${path.basename(backup)}`);
  say(`${uninstall ? 'unregister' : 'register'} ${id}${uninstall ? '' : ' ' + pkg.version} in extensions.json`);
  if (!dry) {
    fs.copyFileSync(registry, backup);
    const tmp = registry + '.whylimit.tmp';
    fs.writeFileSync(tmp, JSON.stringify(next));
    fs.renameSync(tmp, registry);
  }
} else say('no extensions.json yet; VS Code will find the link by scanning the folder');

// 4. A folder marked obsolete is deleted by VS Code at start-up.
let obs = null; try { obs = readJson(obsolete, null); } catch { /* unreadable: leave it */ }
if (obs && typeof obs === 'object' && obs[folder]) {
  say(`clear the obsolete mark on ${folder}`);
  if (!dry) { delete obs[folder]; fs.writeFileSync(obsolete, JSON.stringify(obs)); }
}

console.log(uninstall
  ? `✔ WhyLimit removed. Run "Developer: Reload Window" in every VS Code window.`
  : `✔ WhyLimit ${pkg.version} installed from ${root}.\n  Run "Developer: Reload Window" now in every open VS Code window; a running VS Code may otherwise rewrite extensions.json with the old entry.`);
