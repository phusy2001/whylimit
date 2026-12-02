'use strict';
// Every file and folder WhyLimit reads or writes under the user's home, in one place.
// Resolved once when the module loads (tests point HOME at a temp folder before requiring anything).
const os = require('os');
const path = require('path');

const HOME = os.homedir();
const CLAUDE_DIR = path.join(HOME, '.claude');
const WHYLIMIT_DIR = path.join(CLAUDE_DIR, 'whylimit');

module.exports = {
  HOME,
  CLAUDE_DIR,
  CLAUDE_JSON: path.join(HOME, '.claude.json'),     // Claude Code's own state file
  SETTINGS: path.join(CLAUDE_DIR, 'settings.json'), // Claude Code settings (hooks, retention)
  CLAUDE_MD: path.join(CLAUDE_DIR, 'CLAUDE.md'),    // user-level instructions
  PROJECTS_DIR: path.join(CLAUDE_DIR, 'projects'),  // transcripts
  WHYLIMIT_DIR,
  HISTORY_FILE: path.join(WHYLIMIT_DIR, 'daily.json'),
  GUARD_LOG: path.join(WHYLIMIT_DIR, 'guard.log'),
  /** `~` or `~/x` -> absolute path. */
  expandHome: (p) => (p && p.startsWith('~') ? path.join(HOME, p.slice(1)) : p),
};
