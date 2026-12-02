// Every file and folder WhyLimit reads or writes under the user's home, in one place.
// Resolved once when the module loads (tests point HOME at a temp folder before requiring anything).
import * as os from 'os';
import * as path from 'path';

export const HOME = os.homedir();
export const CLAUDE_DIR = path.join(HOME, '.claude');
export const CLAUDE_JSON = path.join(HOME, '.claude.json'); // Claude Code's own state file
export const SETTINGS = path.join(CLAUDE_DIR, 'settings.json'); // Claude Code settings (hooks, retention)
export const CLAUDE_MD = path.join(CLAUDE_DIR, 'CLAUDE.md'); // user-level instructions
export const PROJECTS_DIR = path.join(CLAUDE_DIR, 'projects'); // transcripts
export const WHYLIMIT_DIR = path.join(CLAUDE_DIR, 'whylimit');
export const HISTORY_FILE = path.join(WHYLIMIT_DIR, 'daily.json');
export const GUARD_LOG = path.join(WHYLIMIT_DIR, 'guard.log');

/** `~` or `~/x` -> absolute path. */
export const expandHome = (p: string) => (p && p.startsWith('~') ? path.join(HOME, p.slice(1)) : p);
