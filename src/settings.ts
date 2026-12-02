// Claude Code's settings.json as WhyLimit touches it: the reminder hook and transcript retention.
// No `vscode` import, so it can be tested on its own.

import * as fs from 'fs';
import * as path from 'path';
import { execFile } from 'child_process';
import { SETTINGS, GUARD_LOG } from './paths';
import { DAY } from './constants';
import type { ClaudeSettings } from './types';
/** the parsed file, {} when it does not exist; throws when it is not valid JSON. */
function readSettings(): ClaudeSettings {
  if (!fs.existsSync(SETTINGS)) return {};
  return JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));
}

/** Writes the file after saving a timestamped backup next to it. */
function writeSettings(s: ClaudeSettings) {
  if (fs.existsSync(SETTINGS)) fs.copyFileSync(SETTINGS, `${SETTINGS}.bak-whylimit-${Date.now()}`);
  fs.mkdirSync(path.dirname(SETTINGS), { recursive: true });
  fs.writeFileSync(SETTINGS, JSON.stringify(s, null, 2) + '\n');
}

/** Is this hook entry WhyLimit's guard? */
const isGuard = (h: { command?: unknown; }| null | undefined) => !!h && typeof h.command === 'string' && h.command.includes('bash-guard.js') && h.command.includes('whylimit');

function guardInstalled() {
  try {
    const s = readSettings();
    return ((s.hooks && s.hooks.PostToolUse) || []).some((m: { hooks?: any[]; }) => (m.hooks || []).some(isGuard));
  } catch { return false; }
}

/** How many times the guard fired in the last 7 days. */
function guardCount(now = Date.now()) {
  try {
    const since = now - 7 * DAY;
    return fs.readFileSync(GUARD_LOG, 'utf8').split('\n').filter((l) => { try { return JSON.parse(l).t >= since; } catch { return false; } }).length;
  } catch { return 0; }
}

/**
 * Returns `s` with WhyLimit's guard removed from PostToolUse and, when `on`, added back with the
 * given absolute node path and script. Other hooks are left as they are; empty containers are dropped.
 * The absolute node path keeps the hook working whatever PATH Claude Code runs it with.
 */
function withGuard(s: ClaudeSettings, on: boolean, node?: string | null, script?: string) {
  s.hooks = s.hooks || {};
  const list: { matcher?: string; hooks: any[]; }[] = (s.hooks.PostToolUse || []).map((m: { hooks?: any[]; }) => ({ ...m, hooks: (m.hooks || []).filter((h) => !isGuard(h)) })).filter((m: { hooks: any[]; }) => m.hooks.length);
  if (on) list.push({ matcher: 'Bash', hooks: [{ type: 'command', command: `"${node}" "${script}"` }] });
  if (list.length) s.hooks.PostToolUse = list; else delete s.hooks.PostToolUse;
  if (!Object.keys(s.hooks).length) delete s.hooks;
  return s;
}

/**
 * Absolute path of the `node` that Claude Code's hooks would find, looked up through the user's
 * login shell (VS Code started from the Dock has a shorter PATH). null when there is none.
 *
 */
function findNode(): Promise<string | null> {
  return new Promise((resolve) => {
    const [cmd, args] = process.platform === 'win32' ? ['where', ['node']] : [process.env.SHELL || '/bin/sh', ['-lc', 'command -v node']];
    execFile(cmd, args, { timeout: 8000 }, (err, out) => {
      const p = err ? '' : String(out).split(/\r?\n/).map((x) => x.trim()).find(Boolean);
      resolve(p || null);
    });
  });
}

export { readSettings, writeSettings, isGuard, guardInstalled, guardCount, withGuard, findNode };
