'use strict';
// Claude Code's settings.json as WhyLimit touches it: the reminder hook and transcript retention.
// No `vscode` import, so it can be tested on its own.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { SETTINGS, GUARD_LOG } = require('./paths');
const { DAY } = require('./constants');

/** @returns {Record<string, any>} the parsed file, {} when it does not exist; throws when it is not valid JSON. */
function readSettings() {
  if (!fs.existsSync(SETTINGS)) return {};
  return JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));
}

/** Writes the file after saving a timestamped backup next to it. */
function writeSettings(s) {
  if (fs.existsSync(SETTINGS)) fs.copyFileSync(SETTINGS, `${SETTINGS}.bak-whylimit-${Date.now()}`);
  fs.mkdirSync(path.dirname(SETTINGS), { recursive: true });
  fs.writeFileSync(SETTINGS, JSON.stringify(s, null, 2) + '\n');
}

/** Is this hook entry WhyLimit's guard? */
const isGuard = (h) => !!h && typeof h.command === 'string' && h.command.includes('bash-guard.js') && h.command.includes('whylimit');

function guardInstalled() {
  try {
    const s = readSettings();
    return ((s.hooks && s.hooks.PostToolUse) || []).some((m) => (m.hooks || []).some(isGuard));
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
function withGuard(s, on, node, script) {
  s.hooks = s.hooks || {};
  const list = (s.hooks.PostToolUse || []).map((m) => ({ ...m, hooks: (m.hooks || []).filter((h) => !isGuard(h)) })).filter((m) => m.hooks.length);
  if (on) list.push({ matcher: 'Bash', hooks: [{ type: 'command', command: `"${node}" "${script}"` }] });
  if (list.length) s.hooks.PostToolUse = list; else delete s.hooks.PostToolUse;
  if (!Object.keys(s.hooks).length) delete s.hooks;
  return s;
}

/**
 * Absolute path of the `node` that Claude Code's hooks would find, looked up through the user's
 * login shell (VS Code started from the Dock has a shorter PATH). null when there is none.
 * @returns {Promise<string | null>}
 */
function findNode() {
  return new Promise((resolve) => {
    const [cmd, args] = process.platform === 'win32' ? ['where', ['node']] : [process.env.SHELL || '/bin/sh', ['-lc', 'command -v node']];
    execFile(cmd, args, { timeout: 8000 }, (err, out) => {
      const p = err ? '' : String(out).split(/\r?\n/).map((x) => x.trim()).find(Boolean);
      resolve(p || null);
    });
  });
}

module.exports = { readSettings, writeSettings, isGuard, guardInstalled, guardCount, withGuard, findNode };
