// Reads what Claude Code itself caches locally (internal, undocumented formats; every field is optional):
//  - ~/.claude.json  additionalModelCostsCache : price per model ($ per million tokens)
//  - ~/.claude.json  cachedUsageUtilization    : real % of the 5-hour and weekly limits, as last fetched
//  - ~/.claude.json  projects[path].disabled*  : MCP servers turned off per project (via /mcp)
//  - ~/.claude/settings.json cleanupPeriodDays : how long transcripts are kept (Claude Code default: 30)
// Results are cached by file modification time and size (a rewrite within one timestamp tick, common on Windows, still changes the size). Account identifiers are never kept.

import * as fs from 'fs';
import { CLAUDE_JSON, SETTINGS } from './paths';
import type { ClaudeState, Price, UsageWindow } from './types';
const DEFAULT_RETENTION_DAYS = 30;

let cache: { mtimeMs: number; size: number; value: ClaudeState | null } = { mtimeMs: -1, size: -1, value: null };

const num = (v: unknown): number | null => (typeof v === 'number' && isFinite(v) ? v : null);

/** Per-token prices for one model entry, or null when the entry is unusable. */
function toPrice(e: Record<string, any> | null | undefined): Price | null {
  if (!e || num(e.inputTokens) == null || num(e.outputTokens) == null) return null;
  const M = 1e6;
  const cw5 = num(e.promptCacheWriteTokens) ?? e.inputTokens * 1.25;
  return {
    in: e.inputTokens / M,
    out: e.outputTokens / M,
    cw5: cw5 / M,
    cw1h: (num(e.promptCacheWrite1hTokens) ?? cw5 * 1.6) / M,
    cr: (num(e.promptCacheReadTokens) ?? e.inputTokens * 0.1) / M,
  };
}

function toWindow(w: Record<string, any> | null | undefined): UsageWindow | null {
  if (!w || num(w.utilization) == null) return null;
  const resetsAt = Date.parse(w.resets_at);
  return { pct: w.utilization, resetsAt: isFinite(resetsAt) ? resetsAt : null };
}

/**
 * { stamp, prices: {model: price}, util: {fetchedAt, five, week} | null, mcpDisabled: {projectPath: [server]}, known }
 * `stamp` changes whenever ~/.claude.json changes, so callers can refresh derived caches.
 */
function readClaudeState(): ClaudeState {
  let st; try { st = fs.statSync(CLAUDE_JSON); } catch { return { stamp: 0, prices: {}, util: null, mcpDisabled: {}, known: false, signedIn: null }; }
  if (cache.value && cache.mtimeMs === st.mtimeMs && cache.size === st.size) return cache.value;
  let d: Record<string, any> = {}; try { const x = JSON.parse(fs.readFileSync(CLAUDE_JSON, 'utf8')); if (x && typeof x === 'object' && !Array.isArray(x)) d = x; } catch { /* keep empty */ }
  const prices: Record<string, Price> = {};
  for (const [model, e] of Object.entries<any>(d.additionalModelCostsCache || {})) {
    const p = toPrice(e); if (p) prices[model] = p;
  }
  let util = null;
  const u = d.cachedUsageUtilization;
  if (u && num(u.fetchedAtMs) && u.utilization) {
    const five = toWindow(u.utilization.five_hour), week = toWindow(u.utilization.seven_day);
    if (five || week) util = { fetchedAt: u.fetchedAtMs, five, week };
  }
  const mcpDisabled: Record<string, string[]> = {};
  for (const [proj, v] of Object.entries<any>(d.projects || {})) {
    const off = [...(v.disabledMcpServers || []), ...(v.disabledMcpjsonServers || [])].filter((x) => typeof x === 'string');
    if (off.length) mcpDisabled[proj] = off;
  }
  // known = the file has the fields WhyLimit relies on (format check)
  const known = !!(d.additionalModelCostsCache || d.cachedUsageUtilization || d.projects);
  // signedIn = Claude Code is signed in to a Claude account (plan limits apply); false usually means an API key,
  // which has no 5-hour or weekly limit. Only the presence of the account record is read.
  const signedIn = !!(d.oauthAccount && typeof d.oauthAccount === 'object');
  const value: ClaudeState = { stamp: st.mtimeMs, prices, util, mcpDisabled, known, signedIn };
  cache = { mtimeMs: st.mtimeMs, size: st.size, value };
  return value;
}

/** Transcript retention in days, and whether the user set it explicitly. */
function retention() {
  try {
    const s = JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));
    if (num(s.cleanupPeriodDays) != null) return { days: s.cleanupPeriodDays, explicit: true };
  } catch { /* missing or invalid: Claude Code uses its default */ }
  return { days: DEFAULT_RETENTION_DAYS, explicit: false };
}

export { readClaudeState, retention, SETTINGS, DEFAULT_RETENTION_DAYS };
