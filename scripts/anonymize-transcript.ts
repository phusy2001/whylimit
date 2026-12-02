// Turns a real Claude Code transcript into a shareable test fixture.
//
//   npx tsx scripts/anonymize-transcript.ts path/to/session.jsonl > fixture.jsonl
//   (optional) --salt=<text>  makes the hashes reproducible; the default salt is random per run.
//
// Kept as they are: the structure and record types, every number and boolean, timestamps, model ids,
// built-in Claude Code tool names (an explicit list; any other `name` is a hash), and the small set of enum-like fields WhyLimit reads (type, subtype, role,
// trigger, kind, ...).
// Replaced by a hash (the same input always gives the same short hash, so references still match):
// ids and uuids, session ids, request ids, cwd, git branch, file paths, skill names, and MCP tool
// names (mcp__server__tool -> mcp__<hash>__<hash>).
// Replaced by a placeholder of the same length ('x' for every non-space character): every other
// string (prompts, replies, thinking, tool inputs, tool output, titles, system prompts).
// The markup WhyLimit's parser keys on survives: the few tags it reads (<system-reminder>, <local-command-stdout>,
// <command-name>... see KEEP_TAGS; any other tag name is replaced by 'x's of the same length) and a leading '<', the section markers of the first request ("deferred tools", "MCP Server
// Instructions", ...), line structure, and "Set model to `id`" local-command output.
// Not preserved: command and file keys inside tool inputs (Bash commands become placeholders,
// so per-command statistics change), and image data (shortened to a few characters).
// The file NAME and its folder name still carry private information: rename them yourself.
// Always read the output before sharing it.

import { createHash, randomBytes } from 'node:crypto';
import * as fs from 'node:fs';

const KEEP_KEYS = new Set([
  'type', 'subtype', 'role', 'trigger', 'kind', 'timestamp', 'version', 'stop_reason', 'service_tier', 'speed',
  'inference_geo', 'effort', 'perTurnEffort', 'entrypoint', 'userType', 'permissionMode', 'operation', 'mode',
  'thinkingDisplay', 'madeBy', 'level', 'querySource', 'media_type', 'promptSource', 'turnOrigin', 'renderedRole',
]);
const MODEL_KEYS = new Set(['model', 'requestedModel', 'advisorModel']);
const HASH_KEYS = new Set([
  'uuid', 'parentUuid', 'logicalParentUuid', 'sourceToolAssistantUUID', 'sessionId', 'requestId', 'requestRef', 'id', 'tool_use_id',
  'messageId', 'snapshotMessageId', 'leafUuid', 'promptId', 'turnPromptId', 'turnAttributionKey', 'hash', 'shapeHash', 'requestDigest',
  'accountUuid', 'organizationUuid', 'slug', 'cwd', 'gitBranch', 'file_path', 'notebook_path', 'trackingPath', 'path', 'prUrl',
  'prRepository', 'frameUrl', 'attributionSkill', 'attributionMcpServer',
]);
/** Claude Code's built-in tools. A `name` outside this list (a custom agent, a plugin tool, anything a person named) is hashed. */
const TOOL_NAMES = new Set([
  'Bash', 'BashOutput', 'KillShell', 'Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'NotebookRead', 'Glob', 'Grep', 'LS',
  'Task', 'Agent', 'TaskOutput', 'TaskStop', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'WebFetch', 'WebSearch', 'TodoWrite',
  'Skill', 'SlashCommand', 'ToolSearch', 'AskUserQuestion', 'EnterPlanMode', 'ExitPlanMode', 'Monitor', 'EnterWorktree', 'ExitWorktree',
]);
/** The only tags whose names stay: the ones the parser (parse.ts, baseline.ts, session.ts) looks for. */
const KEEP_TAGS = new Set(['system-reminder', 'local-command-stdout', 'local-command-stderr', 'command-name', 'command-message', 'command-args', 'local-command-caveat']);
const isHashKey = (k: string) => HASH_KEYS.has(k) || /(Id|Uuid|UUID)$/.test(k);

// Pieces of text that stay as they are inside an otherwise replaced string.
const KEEP_TOKENS = /<\/?[a-zA-Z][a-zA-Z0-9-]*>|deferred tools|MCP Server Instructions|Available agent types|skills are available|\n## |\n- |Contents of |Set model to `[A-Za-z0-9._\-[\]]+`|local-command-stdout>|mcp__[A-Za-z0-9_-]+/g;

function makeAnonymizer(salt: string) {
  const memo = new Map<string, string>();
  const hash = (s: string) => {
    let h = memo.get(s);
    if (!h) { h = 'h' + createHash('sha256').update(salt + '\0' + s).digest('hex').slice(0, 8); memo.set(s, h); }
    return h;
  };
  const mcp = (name: string) => name.split('__').map((p, i) => (i === 0 ? p : hash(p))).join('__');
  const blank = (s: string) => s.replace(/\S/g, 'x');
  /** `<name>` or `</name>`: kept for the tags the parser reads, else the name becomes 'x's (same length). */
  const tag = (t: string) => { const m = /^<(\/?)(.*)>$/.exec(t) as RegExpExecArray; return KEEP_TAGS.has(m[2]) ? t : `<${m[1]}${'x'.repeat(m[2].length)}>`; };

  /** Same length as `s`; only the markup survives. */
  function placeholder(s: string): string {
    let out = ''; let last = 0;
    for (const m of s.matchAll(KEEP_TOKENS)) {
      out += blank(s.slice(last, m.index));
      const tok = m[0];
      out += tok.startsWith('mcp__') ? mcp(tok) : tok.startsWith('<') ? tag(tok) : tok;
      last = (m.index as number) + tok.length;
    }
    return out + blank(s.slice(last));
  }

  function walk(v: unknown, key: string, parent: Record<string, unknown> | null): unknown {
    if (v === null || typeof v === 'number' || typeof v === 'boolean') return v;
    if (Array.isArray(v)) return v.map((x) => walk(x, key, parent));
    if (typeof v === 'object') {
      const o: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) o[k] = walk(x, k, v as Record<string, unknown>);
      return o;
    }
    const s = String(v);
    if (key === 'data' && parent && typeof parent.type === 'string' && parent.type === 'base64') return 'AAAA';
    if (isHashKey(key)) return hash(s);
    if (KEEP_KEYS.has(key)) return s;
    if (MODEL_KEYS.has(key)) return /^[\w.\-[\]]+$/.test(s) ? s : placeholder(s);
    if (key === 'name') return s.startsWith('mcp__') ? mcp(s) : TOOL_NAMES.has(s) ? s : hash(s);
    return placeholder(s);
  }

  return (text: string): string => {
    const out: string[] = [];
    for (const raw of (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split('\n')) {
      const line = raw.replace(/\r$/, '');
      if (!line.trim()) continue;
      try { out.push(JSON.stringify(walk(JSON.parse(line), '', null))); } catch { /* damaged line: dropped, never copied */ }
    }
    return out.join('\n') + '\n';
  };
}

/** Anonymizes the text of a .jsonl transcript. */
function anonymize(text: string, salt: string = randomBytes(8).toString('hex')): string {
  return makeAnonymizer(salt)(text);
}

export { anonymize };

if (require.main === module) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--'));
  const salt = (args.find((a) => a.startsWith('--salt=')) || '').slice(7) || undefined;
  if (!file) { console.error('usage: tsx scripts/anonymize-transcript.ts <session.jsonl> [--salt=text] > fixture.jsonl'); process.exit(2); }
  process.stdout.write(anonymize(fs.readFileSync(file, 'utf8'), salt));
}
