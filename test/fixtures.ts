// Builds a fake home folder with Claude Code transcripts, so tests never touch real data.
// Call setup() BEFORE requiring any WhyLimit module: they resolve paths from os.homedir().

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
const HOUR = 3600e3;

function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'whylimit-test-'));
  process.env.HOME = home;
  process.env.USERPROFILE = home; // os.homedir() reads this one on Windows
  fs.mkdirSync(path.join(home, '.claude', 'projects'), { recursive: true });
  return home;
}

/** Transcript writer: one session file, records appended in order. */
function session(root: string, project: string, sid: string) {
  const dir = path.join(root, project);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${sid}.jsonl`);
  const lines: string[] = [];
  let n = 0;
  const w = {
    file,
    /** Assistant reply with the given usage; `tools` = [{ name, input, resultChars }]. */
    reply(t: number, { model = 'claude-sonnet-test', input = 0, read = 0, write = 0, write1h = 0, out = 100, think = 0, tools = [], side = false, skill, version, speed, extra }: { model?: string; input?: number; read?: number; write?: number; write1h?: number; out?: number; think?: number; tools?: any[]; side?: boolean; skill?: string; version?: string; speed?: string; extra?: Record<string, unknown> } = {}) {
      const id = `req-${sid}-${++n}`;
      const content = tools.map((x, i) => ({ type: 'tool_use', id: `${id}-t${i}`, name: x.name, input: x.input || {} }));
      lines.push(JSON.stringify({
        type: 'assistant', timestamp: new Date(t).toISOString(), sessionId: sid, requestId: id, isSidechain: side, ...(skill ? { attributionSkill: skill } : {}), ...(version ? { version } : {}),
        message: {
          model, content,
          usage: {
            input_tokens: input, cache_read_input_tokens: read, cache_creation_input_tokens: write + write1h,
            cache_creation: { ephemeral_5m_input_tokens: write, ephemeral_1h_input_tokens: write1h },
            output_tokens: out, output_tokens_details: { thinking_tokens: think }, ...(speed ? { speed } : {}), ...extra,
          },
        },
      }));
      tools.forEach((x, i) => lines.push(JSON.stringify({
        type: 'user', timestamp: new Date(t + 1000).toISOString(),
        message: { content: [{ type: 'tool_result', tool_use_id: `${id}-t${i}`, content: 'x'.repeat(x.resultChars || 0) }] },
      })));
      return w;
    },
    /**
     * Claude Code's running cost for the session (a `cost-state` record). `models` = per model id the token counts
     * (in/out/cr/cw5/cw1h) and costUSD; `spaced` writes it with spaces after colons.
     */
    costState({ models = {}, total, unknown = false, spaced = false, session = sid }: { models?: Record<string, { in?: number; out?: number; cr?: number; cw5?: number; cw1h?: number; cost: number; nosplit?: boolean; web?: number }>; total?: number; unknown?: boolean; spaced?: boolean; session?: string } = {}) {
      const modelUsage = Object.fromEntries(Object.entries(models).map(([m, u]) => [m, {
        inputTokens: u.in || 0, outputTokens: u.out || 0, thinkingTokens: 0, cacheReadInputTokens: u.cr || 0, cacheCreationInputTokens: (u.cw5 || 0) + (u.cw1h || 0),
        ...(u.nosplit ? {} : { cacheCreationEphemeral5mInputTokens: u.cw5 || 0, cacheCreationEphemeral1hInputTokens: u.cw1h || 0 }), webSearchRequests: u.web || 0, costUSD: u.cost,
      }]));
      const rec = { type: 'cost-state', sessionId: session, totalCostUSD: total ?? Object.values(models).reduce((a, u) => a + u.cost, 0), totalAPIDuration: 1, modelUsage, hasUnknownModelCost: unknown };
      lines.push(spaced ? JSON.stringify(rec, null, 1).replace(/\s*\n\s*/g, ' ') : JSON.stringify(rec));
      return w;
    },
    /** What Claude Code writes when you type /model: local command output, before any reply. */
    modelSwitch(t: number, model: string) {
      lines.push(JSON.stringify({ type: 'user', timestamp: new Date(t).toISOString(), message: { content: `<local-command-stdout>Set model to \`${model}\`</local-command-stdout>` } }));
      return w;
    },
    /** A message that merely mentions the words (must NOT count as a switch). */
    mention(t: number, text: string) {
      lines.push(JSON.stringify({ type: 'user', timestamp: new Date(t).toISOString(), message: { content: text } }));
      return w;
    },
    compact(t: number, trigger: string, pre: number, post?: number) {
      lines.push(JSON.stringify({ type: 'system', subtype: 'compact_boundary', isSidechain: false, timestamp: new Date(t).toISOString(), compactMetadata: { trigger, preTokens: pre, postTokens: post } }));
      return w;
    },
    save() { fs.writeFileSync(file, lines.join('\n') + '\n'); return w; },
  };
  return w;
}

/** ~/.claude.json with a price table and cached utilization; `signedIn` adds the account record (default: none, like an API-key setup). */
function claudeJson(home: string, { prices = {}, util = null, projects = null, signedIn = false }: { prices?: Record<string, unknown>; util?: { fetchedAt: number; five: unknown; week: unknown } | null; projects?: Record<string, unknown> | null; signedIn?: boolean } = {}) {
  const d: Record<string, unknown> = { additionalModelCostsCache: prices };
  if (projects) d.projects = projects;
  if (signedIn) d.oauthAccount = { accountUuid: 'test' }; // a Claude account is signed in: plan limits apply
  if (util) d.cachedUsageUtilization = { fetchedAtMs: util.fetchedAt, accountUuid: 'test', utilization: { five_hour: util.five, seven_day: util.week } };
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify(d));
}

export { setup, session, claudeJson, HOUR };
