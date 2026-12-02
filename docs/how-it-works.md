# How WhyLimit works

Details behind the panel. For installing and daily use, see the [README](../README.md).

## Status bar

Shows the size of the conversation you are working in (main sessions written in the last 10 minutes), updated every 15 seconds.

| Text | Colour | Meaning |
|---|---|---|
| `Chat: 87k` | normal | below the yellow threshold |
| `Long chat: 120k` | yellow | at or above yellow (100k by default) |
| `Too long: 160k · /compact` | red | at or above red (150k by default) |
| `WhyLimit` | normal | nothing active in the last 10 minutes |

Several sessions: it shows the worst one, plus `(+N)`. The tooltip lists them with title, length and model. Each session uses its own model's thresholds. When the 5-hour limit reaches 80% or the weekly one 90%, the text adds it (`· 5h 84%`). The first time a conversation turns red, a notification offers **Copy /compact** and **Copy hand-off**.

## The panel

Header: scope (open project / all projects), period (1, 7, 30 days), refresh, language. Analysis runs on a background thread, and the panel refreshes itself when visible and older than 5 minutes.

- **Overview:** verdict (with an estimated saving when at least 5%); up to five suggestions; five health cards; quota; trend against the previous period, a warning when today costs far more than a typical day, and how each project moved (all-projects view); the three costliest sessions; a usage chart (hourly for 1 day, daily otherwise); collapsed technical details.
- **Culprits:** start-up cost breakdown (read from the newest session's first request), costliest shell commands, the reminder hook switch, repeated reads and commands (3+ times), and model by type of work.
- **Sessions:** hand-off (a summary built from transcript facts, or a request asking Claude to write one) and a turn-by-turn replay of the ten costliest sessions with thresholds, compactions and the six biggest jumps.
- **Progress:** before/after of tracked suggestions, usage by week, history retention, weekly report export.

**Health cards** (OK / Watch / Fix):

| Card | Measures | Watch | Fix |
|---|---|---|---|
| Conversations too long | share of usage re-reading conversations above the red threshold | 15% | 30% |
| Start-up cost per session | average size of a new session | 30k tokens | 60k tokens |
| Using the strongest model | share of usage on the expensive model line | 30% | 60% |
| Background helpers | share from subagents | 20% | 40% |
| Long replies | share spent on text Claude writes, including thinking | 20% | 35% |

## Suggestions

Ordered: compact first, then the top-5 context drivers that are at least 12% each, then model suggestions; at most five.

| Suggestion | Shown when | Copies |
|---|---|---|
| Compact or clear earlier | "too long" card not OK, or 2+ automatic compactions | `/compact` |
| Shorter replies / limit command output / read files selectively | that driver ≥ 12% | a request asking Claude to save a rule in `~/.claude/CLAUDE.md` |
| Reduce start-up cost | start-up is a top driver and its card not OK | `/mcp` |
| Turn off MCP server *X* | that server ≥ 12% | `/mcp` |
| Start a fresh session | content left after compaction ≥ 12% | – |
| Ask helpers for short reports | helper results ≥ 12% | – |
| Use a lighter model | "strongest model" card not OK | `/model` |
| Run routine work on a lighter model | the saving is at least 1% | `/model` |

WhyLimit never edits CLAUDE.md itself; the copied request asks Claude to.

## Tracking the effect of a change

Press **I did this** on a suggestion, or let WhyLimit detect it: the rule is in `~/.claude/CLAUDE.md`, `<project>/CLAUDE.md` or `<project>/.claude/CLAUDE.md`, or the MCP server is turned off (in `~/.claude.json`) or gone from the newest session's start-up. Progress then compares the 7 days before with the period since (up to 30 days), using the measure the suggestion targets: **Better**, **Worse** or **Same** (under 10% change). With fewer than 30 replies on either side it says **Not enough data**; it needs one day of data after the change. If Claude Code already deleted the old transcripts, stored daily summaries are used. Different periods have different work, so read it as a signal, not proof.

## Quota

Claude Code caches your real 5-hour and weekly percentages in `~/.claude.json`. WhyLimit shows them plus its estimate of usage since the fetch, the reset time, and for the week today's usage against a steady 1/7-per-day pace.

- **Estimate:** each new real figure is stored as a comparison point (30 days). For each, WhyLimit divides the cost inside that window by the %, and uses the median of the last 8 points as the budget (points under 5% are skipped; with 3+ points it shows the spread).
- **No real figures** (older Claude Code, API key): the 5-hour block is compared with your heaviest and median blocks of the last 14 days (warning at 80% of the heaviest or 2× the median, needs 3 past blocks). For the week, use **WhyLimit: Calibrate with /usage**. API-key users have no such limits, and the section says so.
- The real figure is account-wide (claude.ai and other machines count); WhyLimit only sees this machine and `extraDirs`.

## Long-term history

Claude Code deletes transcripts older than `cleanupPeriodDays` (30 by default). WhyLimit keeps a small daily summary in `~/.claude/whylimit/daily.json` (about a minute after start, then every 6 hours if needed; right away on the first panel load). It feeds **Usage by week** (up to 26 weeks) and before/after. **Keep 90 days of history** backs up `~/.claude/settings.json` and sets `cleanupPeriodDays` to 90.

## Conversation-length thresholds

They flag **cost**, not a full window: every turn re-reads the whole conversation. Per model, the first that applies:

1. Your setting: `whylimit.contextWarnK` / `contextAlertK` (thousands of tokens, `0` = automatic). Red stays at least 10k above yellow.
2. Learned: the median length at which that model auto-compacted in the last 30 days (refreshed every 30 minutes). Yellow = min(100k, 50% of it), red = min(150k, 75% of it).
3. Default: 100k yellow, 150k red.

A model is adjusted only after it has auto-compacted at least once, and defaults are never raised. Hover the status bar item to see the values in use.

## Reminder hook

`src/hooks/bash-guard.ts` (shipped as `dist/hooks/bash-guard.js`) is an optional Claude Code `PostToolUse` hook. When a Bash command prints more than `WHYLIMIT_BASH_LIMIT` characters (default 20000, about 6k tokens), it adds a short note asking Claude to limit output next time. It never blocks or changes a command, and logs to `~/.claude/whylimit/guard.log`. Enable or disable it in the Culprits tab or with the commands below: WhyLimit asks first, backs up `~/.claude/settings.json`, and only touches its own entry. It needs Node.js (found through your login shell) and applies to sessions started afterwards.

## Weekly digest and export

Every 7 days a notification summarizes the week (the first run only starts the clock). **WhyLimit: Export Report** saves a Markdown report (default `~/Documents/whylimit-YYYY-MM-DD.md`): verdict, trend, quota, cards, suggestions, top drivers, start-up breakdown, costliest commands and the five costliest sessions. Session titles become "Session 1, 2…" unless `whylimit.exportSessionTitles` is on.

## How the numbers are computed

- **Cost** is in API-price-equivalent dollars from Claude Code's price table (`additionalModelCostsCache`): fresh input, cache writes (5-minute and 1-hour, split by `usage.cache_creation`), cache reads, and output (thinking counted as output and shown separately). A model id is matched exactly, then with or without a date suffix, then by family. With no table, fixed Sonnet-like prices ($3 / $3.75 / $6 / $0.30 / $15 per million) are scaled by family (Haiku ⅓, Sonnet 1, Opus and Fable 5/3). Whether subscription limits follow API prices is not published; the real-figure comparison points absorb a constant difference.
- **Bottom-up:** each request's cost summed per dimension (token type, model, main vs helper, skill, MCP server, session, day, hour).
- **Top-down:** each turn's context growth is split between Claude's previous message and that turn's tool results (by size); each piece is charged when written and on every later turn until the next compaction. The first turn is the **start-up**, the first after a compaction is **left over after compaction**.
- **Compactions** come from `compact_boundary` records. A drop of more than 40% without one starts a new segment but is not counted.
- **Estimated saving:** the cache-read cost above the yellow threshold.
- **Expensive vs lighter model** is decided by price: the cheapest non-small model line is the reference; a model priced at least 1.5× higher is expensive. **Routine work** is a listed skill, or a short, barely growing session (up to 8 replies).
- **Format check:** if most replies lack the usage fields, or `~/.claude.json` has none of the fields used, the panel warns instead of showing wrong numbers.
- **Duplicates** across files (resumed sessions, helper transcripts) are counted once. Tool output tokens are estimated from characters (÷ 3.5).

Card thresholds (`LIMITS` in `src/report.ts`) and the 12% driver cut-off are judgment calls, not official figures.

## Data source

`~/.claude/projects/<project>/*.jsonl` (plus `extraDirs`), including `subagents/`, never older than 60 days. Fields used: `message.usage`, `message.model`, `isSidechain`, `attributionSkill`, `attributionMcpServer`, `requestId`, `sessionId`, `timestamp`, `gitBranch`, `cwd`, tool inputs and result sizes, human prompts (`origin.kind = human`), the *"Set model to …"* line written by `/model`, and `ai-title`, `api-request-shape`, `api-request-blob` and `compact_boundary` records. From `~/.claude.json`: `additionalModelCostsCache`, `cachedUsageUtilization`, `disabledMcpServers` / `disabledMcpjsonServers`; from `~/.claude/settings.json`: `cleanupPeriodDays`. These formats are internal to Claude Code and may change; every field is optional and WhyLimit falls back when one is missing.
