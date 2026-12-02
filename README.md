# WhyLimit

> Unofficial usage insights for Claude Code. Not affiliated with or endorsed by Anthropic.

A VS Code extension that answers, in plain language: **"What is contributing to my limits usage, and what should I do about it?"**

It reads what Claude Code already stores on your machine (session transcripts in `~/.claude/projects`, and the price table and limit percentages cached in `~/.claude.json`), explains where usage goes, shows how close you are to the 5-hour and weekly limits, compares it with your own history, and gives actions you can paste into Claude. There are no network calls. The panel is in English (default) or Vietnamese.

## Install

Requires VS Code 1.85+ and Node.js 20+ (for development and the local install). There are no runtime dependencies.

```bash
cd ~/.claude/tools/whylimit
npm install            # once: development tools only
npm run install-local  # builds dist/, links the folder into ~/.vscode/extensions, registers it
```

Then run **Developer: Reload Window** in every open VS Code window.

- `npm run install-local -- --dry-run` shows what would change; `npm run uninstall-local` removes it.
- After a version bump or a code change: `npm run install-local` (or `npm run build`), then reload. `dist/` is not committed.
- Other VS Code builds: `VSCODE_EXTENSIONS=~/.vscode-insiders/extensions npm run install-local`.
- If WhyLimit was installed from a `.vsix`, uninstall that copy first.
- **Share as a file:** `npm run package` writes `build/whylimit-<version>.vsix` (install with *Extensions → … → Install from VSIX…*).
- **Develop:** `npm run watch`, then `code --extensionDevelopmentPath=.`.

## Using it

1. After the reload, a **WhyLimit** item appears in the status bar and a one-time welcome says how many sessions were found. It offers **Keep 90 days of history** when Claude Code deletes conversations sooner than 60 days.
2. Click the item (or run **WhyLimit: Show Insights**) to open the panel.
3. Read the verdict and the suggestions in **Overview**; press a copy button and paste it into Claude Code.
4. If **Quota** shows no figures, run `/usage` in Claude Code once.

A folder with no Claude Code sessions shows all projects instead of an empty page.

### Status bar

Shows the size of the conversation you are working in (main sessions written in the last 10 minutes), updated every 15 seconds.

| Text | Colour | Meaning |
|---|---|---|
| `Chat: 87k` | normal | below the yellow threshold |
| `Long chat: 120k` | yellow | at or above yellow (100k by default) |
| `Too long: 160k · /compact` | red | at or above red (150k by default) |
| `WhyLimit` | normal | nothing active in the last 10 minutes |

Several sessions: it shows the worst one, plus `(+N)`. The tooltip lists them with title, length and model. Each session uses its own model's thresholds. When the 5-hour limit reaches 80% or the weekly one 90%, the text adds it (`· 5h 84%`). The first time a conversation turns red, a notification offers **Copy /compact** and **Copy hand-off**.

### The panel

Header: scope (open project / all projects), period (1, 7, 30 days), refresh, language. Analysis runs on a background thread, and the panel refreshes itself when visible and older than 5 minutes.

- **Overview:** verdict (with an estimated saving when at least 5%); up to five suggestions; five health cards; quota; trend against the previous period; the three costliest sessions; a usage chart (hourly for 1 day, daily otherwise); collapsed technical details.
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

### Suggestions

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

### Tracking the effect of a change

Press **I did this** on a suggestion, or let WhyLimit detect it: the rule is in `~/.claude/CLAUDE.md`, `<project>/CLAUDE.md` or `<project>/.claude/CLAUDE.md`, or the MCP server is turned off (in `~/.claude.json`) or gone from the newest session's start-up. Progress then compares the 7 days before with the period since (up to 30 days), using the measure the suggestion targets: **Better**, **Worse** or **Same** (under 10% change). With fewer than 30 replies on either side it says **Not enough data**; it needs one day of data after the change. If Claude Code already deleted the old transcripts, stored daily summaries are used. Different periods have different work, so read it as a signal, not proof.

### Quota

Claude Code caches your real 5-hour and weekly percentages in `~/.claude.json`. WhyLimit shows them plus its estimate of usage since the fetch, the reset time, and for the week today's usage against a steady 1/7-per-day pace.

- **Estimate:** each new real figure is stored as a comparison point (30 days). For each, WhyLimit divides the cost inside that window by the %, and uses the median of the last 8 points as the budget (points under 5% are skipped; with 3+ points it shows the spread).
- **No real figures** (older Claude Code, API key): the 5-hour block is compared with your heaviest and median blocks of the last 14 days (warning at 80% of the heaviest or 2× the median, needs 3 past blocks). For the week, use **WhyLimit: Calibrate with /usage**. API-key users have no such limits, and the section says so.
- The real figure is account-wide (claude.ai and other machines count); WhyLimit only sees this machine and `extraDirs`.

### Long-term history

Claude Code deletes transcripts older than `cleanupPeriodDays` (30 by default). WhyLimit keeps a small daily summary in `~/.claude/whylimit/daily.json` (about a minute after start, then every 6 hours if needed; right away on the first panel load). It feeds **Usage by week** (up to 26 weeks) and before/after. **Keep 90 days of history** backs up `~/.claude/settings.json` and sets `cleanupPeriodDays` to 90.

### Conversation-length thresholds

They flag **cost**, not a full window: every turn re-reads the whole conversation. Per model, the first that applies:

1. Your setting: `whylimit.contextWarnK` / `contextAlertK` (thousands of tokens, `0` = automatic). Red stays at least 10k above yellow.
2. Learned: the median length at which that model auto-compacted in the last 30 days (refreshed every 30 minutes). Yellow = min(100k, 50% of it), red = min(150k, 75% of it).
3. Default: 100k yellow, 150k red.

A model is adjusted only after it has auto-compacted at least once, and defaults are never raised. Hover the status bar item to see the values in use.

### Reminder hook

`src/hooks/bash-guard.ts` (shipped as `dist/hooks/bash-guard.js`) is an optional Claude Code `PostToolUse` hook. When a Bash command prints more than `WHYLIMIT_BASH_LIMIT` characters (default 20000, about 6k tokens), it adds a short note asking Claude to limit output next time. It never blocks or changes a command, and logs to `~/.claude/whylimit/guard.log`. Enable or disable it in the Culprits tab or with the commands below: WhyLimit asks first, backs up `~/.claude/settings.json`, and only touches its own entry. It needs Node.js (found through your login shell) and applies to sessions started afterwards.

### Weekly digest and export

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

## Commands

| Command | What it does |
|---|---|
| `WhyLimit: Show Insights` | Open the panel |
| `WhyLimit: Calibrate with /usage` | Type the weekly % as a comparison point (only needed without real figures) |
| `WhyLimit: Copy Hand-off for Current Session` | Copy the hand-off text of the latest session |
| `WhyLimit: Export Report` | Save the Markdown report |
| `WhyLimit: Enable Reminder Hook` / `Disable Reminder Hook` | Add or remove the Bash reminder hook |
| `WhyLimit: Keep 90 Days of Claude Code History` | Set `cleanupPeriodDays` to 90 (with a backup) |

## Settings

| Setting | Default | Description |
|---|---|---|
| `whylimit.days` | `7` | Period of the analysis (the panel buttons set 1, 7 or 30) |
| `whylimit.scope` | `workspace` | `workspace` or `all` |
| `whylimit.language` | `en` | `en` or `vi` |
| `whylimit.contextWarnK` | `0` (auto) | Yellow threshold, thousands of tokens |
| `whylimit.contextAlertK` | `0` (auto) | Red threshold, thousands of tokens |
| `whylimit.extraDirs` | `[]` | Extra folders to read (copies of another machine's `~/.claude/projects`); they count toward usage, trends and quota, never the status bar. Matched to projects by folder name; `~` is expanded |
| `whylimit.routineSkills` | `create-commit`, `create-pull-request`, `sync-docs`, `build-release`, `commit`, `commit-push-pr` | Skills counted as routine work |
| `whylimit.exportSessionTitles` | `false` | Include session titles in exports |

Threshold changes apply immediately; new settings appear in the Settings UI after a reload.

## What WhyLimit writes, and privacy

It only reads transcripts and makes no network requests. It writes:

| Where | What |
|---|---|
| VS Code extension storage | Tracked suggestions, dismissed auto-detections, last digest time, quota comparison points (30 days) |
| VS Code user settings | `whylimit.*` values changed from the panel |
| `~/.claude/whylimit/daily.json` | Daily summaries per project: costs and before/after figures, no titles or content |
| `~/.claude/settings.json` (+ timestamped backup) | One hook entry, or `cleanupPeriodDays`; only when you ask |
| `~/.claude/whylimit/guard.log` | One line per large output (time, session id, size, first 200 characters of the command); only while the hook is on |
| The file you choose | The exported report |

From `~/.claude.json` it reads only the price table, the cached limit figures and each project's disabled MCP servers; it never stores the account identifier next to them.

## Code layout

| Path | Purpose |
|---|---|
| `src/extension.ts` | Entry point: creates the classes in `src/ext/` and wires them together |
| `src/ext/` | The VS Code side, one class per concern: `EngineClient` (worker thread), `Store` (globalState), `Insights`, `Panel`, `StatusBar`, `Commands`, `Notices`; `config.ts` reads the settings |
| `src/engine.ts`, `src/worker.ts` | Everything that reads data, without VS Code, and the background thread that runs it (with a direct fallback) |
| `src/analyzer/` | Transcript analysis, one concern per file (`parse`, `pricing`, `limits`, `requests`, `attribution`, `baseline`, `classify`, `tools`, `roots`, `session`, `analyze`); `index.ts` is the public API |
| `src/report.ts` | Turns analysis into a language-neutral report: cards, verdict, suggestions, culprits, trend, chart, 5-hour blocks, before/after |
| `src/quota.ts`, `src/history.ts`, `src/settings.ts`, `src/claude-state.ts` | Quota estimates; daily summaries; Claude Code's `settings.json` (no VS Code import); `~/.claude.json` reader |
| `src/i18n/` | All text: `texts.ts` is the interface both `vi.ts` and `en.ts` must satisfy, so the compiler catches drift |
| `src/render.ts`, `src/ui/` | The panel HTML; `ui/` has the stylesheet, the webview script `client.js` (the only plain JavaScript) and the Markdown export |
| `src/hooks/bash-guard.ts` | The reminder hook |
| `src/paths.ts`, `constants.ts`, `types.ts` | Every `~/.claude` path, shared constants, shared data shapes |
| `scripts/` | `build.ts` (esbuild into `dist/`, what the `.vsix` ships), `install-local.ts` |
| `test/` | Unit tests with a fake-transcript builder; `test/integration/` runs WhyLimit inside a real VS Code |
| `tsconfig.json`, `eslint.config.ts`, `.github/workflows/ci.yml` | Strict TypeScript, lint rules (no `!` outside tests), CI |

**Data source:** `~/.claude/projects/<project>/*.jsonl` (plus `extraDirs`), including `subagents/`, never older than 60 days. Fields used: `message.usage`, `message.model`, `isSidechain`, `attributionSkill`, `attributionMcpServer`, `requestId`, `sessionId`, `timestamp`, `gitBranch`, `cwd`, tool inputs and result sizes, human prompts (`origin.kind = human`), the *"Set model to …"* line written by `/model`, and `ai-title`, `api-request-shape`, `api-request-blob` and `compact_boundary` records. From `~/.claude.json`: `additionalModelCostsCache`, `cachedUsageUtilization`, `disabledMcpServers` / `disabledMcpjsonServers`; from `~/.claude/settings.json`: `cleanupPeriodDays`. These formats are internal to Claude Code and may change; every field is optional and WhyLimit falls back when one is missing.

## Development and tests

```bash
npm run check             # lint + typecheck + unit tests
npm run coverage          # unit tests with a coverage report
npm run test:integration  # real VS Code (macOS); set VSCODE_PATH elsewhere
```

`npm run package` runs `check` first, and CI runs `check` and the build on every push and pull request. Unit tests use a temporary fake home folder, so they never read or change your real `~/.claude`. They cover pricing, compactions, thresholds, quota, 5-hour blocks, history, before/after, "done" detection and the format check, and render the whole panel and the Markdown export in both languages (failing on any `undefined` or `NaN` in the text). The integration test starts a separate VS Code with a temporary profile and checks that the extension activates, its commands exist, the panel renders on the background thread, the first run defaults to English with welcome data, and the status bar gets a text. Your profile and `~/.claude` are not touched.

## Known limitations

- Costs are API-price equivalents from local transcripts, not Anthropic's accounting; the part of a real figure added since the last fetch is an estimate.
- It sees only Claude Code on this machine plus `extraDirs`; claude.ai usage is inside the real figures but cannot be broken down.
- Detailed analysis covers only the days Claude Code keeps; daily summaries start when WhyLimit first runs.
- Splitting context growth between causes is approximate. Auto-detection of "done" relies on wording and the newest session's start-up; stop tracking an item if it is wrong.
- Developed and tested on macOS; Linux and Windows are untested.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Status bar shows only `WhyLimit` | No session was active in the last 10 minutes |
| Code changes or new settings do not appear | `npm run build` (or `install-local`), then reload the window |
| Quota % differs from `/usage` | The real figure is from Claude Code's last fetch; run `/usage` to refresh it |
| Quota says there are no figures | Run `/usage` once, or use **Calibrate with /usage** |
| Quota says Claude Code is not signed in | No account record in `~/.claude.json`, usually an API key: no 5-hour or weekly limit, and the costs shown are real spend |
| "No Claude Code history" | Nothing in `~/.claude/projects`; use Claude Code for a while or add copied folders with `whylimit.extraDirs` |
| Usage by week lacks data | It needs at least two weeks of daily summaries; deleted days cannot be recovered |
| "Not enough history" in the 5-hour block | Fewer than three past blocks in the last 14 days |
| A suggestion shows *Detected as done* but you did not do it | A CLAUDE.md has matching wording, or an MCP server was missing at start-up; press **Stop tracking** |

## License

MIT. See `LICENSE`. Changes per version: `CHANGELOG.md`.
