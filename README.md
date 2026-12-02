# WhyLimit

> Unofficial usage insights for Claude Code. Not affiliated with or endorsed by Anthropic.

WhyLimit is a VS Code extension that answers, in plain language: **"What's contributing to my limits usage, and what should I do about it?"**

It reads what Claude Code already stores on your machine: the session transcripts (`~/.claude/projects`), and the price table and real limit percentages Claude Code caches in `~/.claude.json`. It explains where your usage goes, shows how close you are to your limits, compares it with your own history, and gives concrete actions you can paste straight into Claude. Nothing is sent anywhere: there are no network calls.

The panel is available in English (the default) and Vietnamese and is written for people who don't code. Technical terms appear only as small notes.

## Contents

- [Install and update](#install-and-update)
- [Quick start](#quick-start)
- [Status bar](#status-bar)
- [The panel](#the-panel)
- [Suggestions and action buttons](#suggestions-and-action-buttons)
- [Tracking the effect of a change](#tracking-the-effect-of-a-change)
- [Quota: 5-hour and weekly limits](#quota-5-hour-and-weekly-limits)
- [Long-term history](#long-term-history)
- [Conversation-length thresholds](#conversation-length-thresholds)
- [Reminder hook](#reminder-hook)
- [Weekly digest and export](#weekly-digest-and-export)
- [How the numbers are computed](#how-the-numbers-are-computed)
- [Commands](#commands)
- [Settings](#settings)
- [What WhyLimit writes, and privacy](#what-whylimit-writes-and-privacy)
- [Code layout and data source](#code-layout-and-data-source)
- [Tests](#tests)
- [Known limitations](#known-limitations)
- [Troubleshooting](#troubleshooting)

## Install and update

WhyLimit has no runtime dependencies. The source is TypeScript, bundled by esbuild into `dist/` (`npm run build`; `npm run install-local` does it for you, and after editing code `npm run watch` rebuilds on every save, then reload the window). It requires VS Code 1.85 or newer.

**Install (local), one command:**

```bash
cd ~/.claude/tools/whylimit
npm run install-local
```

Then run **Developer: Reload Window** from the Command Palette (`Cmd+Shift+P`) right away, in every open VS Code window. The script:

- links this folder into `~/.vscode/extensions` as `local.whylimit-<version>` (the version from `package.json`), replacing older WhyLimit links;
- registers it in VS Code's `~/.vscode/extensions/extensions.json`, after backing that file up as `extensions.json.bak-whylimit-<time>`;
- clears an "obsolete" mark VS Code may have left on that folder name (VS Code would delete the folder at start-up).

Options:

- `npm run install-local -- --dry-run` prints what would change and changes nothing.
- `npm run uninstall-local` removes the link and the registration.
- Other VS Code builds: `VSCODE_EXTENSIONS=~/.vscode-insiders/extensions npm run install-local`.
- If WhyLimit was installed from a `.vsix`, the script stops and asks you to uninstall that copy from the Extensions view first.

**After a version bump:** run `npm run install-local` again, then reload. It renames the link and updates the registry.

**By hand** (what the script does; run `npm run build` first): `ln -s ~/.claude/tools/whylimit ~/.vscode/extensions/local.whylimit-<version>`, then add or update the `local.whylimit` entry in `extensions.json` (`version`, `location`, `relativeLocation`), and reload.

**Update:** edit the files in `~/.claude/tools/whylimit` (or put a new copy there), then run **Developer: Reload Window** again. New or changed settings only appear in the Settings UI after a reload.

**Share as a file (.vsix):** build a package that others install with **Extensions → … → Install from VSIX…** (no symlink needed):

```bash
cd ~/.claude/tools/whylimit
npm run package
```

This downloads Microsoft's official packaging tool (`@vscode/vsce`) the first time and writes `build/whylimit-<version>.vsix`. Tests and development files are left out (`.vscodeignore`).

**Develop:** open this folder in VS Code and press **F5** to start an Extension Development Host with WhyLimit loaded.

**Checks:** run `npm install` once (development tools only; nothing is added to the `.vsix`), then `npm run check`: ESLint, the TypeScript check and the unit tests in one go (each also runs alone as `npm run lint`, `typecheck`, `test`). `npm run coverage` prints which lines the unit tests reach. `npm run package` runs `check` first and stops if it fails, and GitHub Actions (`.github/workflows/ci.yml`) runs `check` and the build on every push and pull request.

**Version:** set only in `package.json`. The Extensions view and the bottom of the WhyLimit panel both read it from there. Changes per version are listed in `CHANGELOG.md`, which VS Code also shows in the extension's *Changelog* tab.

## Quick start

1. Reload the window after installing. A **WhyLimit** item appears on the right of the status bar, and a one-time welcome notification says how many Claude Code sessions WhyLimit found and over how many days. It offers **Open analysis**, and **Keep 90 days of history** when Claude Code deletes conversations sooner than 60 days (old conversations are deleted every day, so this is worth doing early). With no Claude Code history at all, it says so instead.
2. Click the status bar item (or run **WhyLimit: Show Insights**) to open the panel.
3. Read the one-sentence verdict at the top of **Overview** and the up to five suggestions under it.
4. Press a suggestion's copy button, paste into Claude Code's chat box, and send.
5. Look at **Quota** in Overview: the 5-hour and weekly limit percentages come straight from Claude Code. If the section says there are no figures yet, run `/usage` in Claude Code once. With an API key (no Claude sign-in) there are no such limits, and the section says so.
6. Optional: if you skipped it in the welcome, press **Keep 90 days of history** in the Progress tab.
7. Optional: switch the panel to Vietnamese with the **Tiếng Việt** button at the top right, or the `whylimit.language` setting.

**Opening a folder you have never used Claude Code in:** instead of an empty page, the panel and the status bar show all projects, with a note under the controls (*"brand-new has no Claude Code sessions yet, so all projects are shown"*). The project button is disabled until that folder has a session.

## Status bar

The status bar item shows the size of the conversation you are working in right now: the main sessions of the open project (or of any project when the panel's scope is *All projects*) written in the last 10 minutes.

| Text | Colour | Meaning |
|---|---|---|
| `Chat: 87k` | Normal | Below the yellow threshold |
| `Long chat: 120k` | Yellow | At or above the yellow threshold (100k by default) |
| `Too long: 160k · /compact` | Red | At or above the red threshold (150k by default) |
| `WhyLimit` | Normal | No session was active in the last 10 minutes |

- **Several sessions at once:** the item shows the session that costs most per turn (the highest colour, then the longest), with the number of other running sessions, for example `Too long: 160k (+2)`. The tooltip lists every running session with its title, length and model.
- **Thresholds** are WhyLimit's own, not official limits. They can be set in Settings or adjusted automatically per model; see [Conversation-length thresholds](#conversation-length-thresholds).
- **Refresh:** the item updates every 15 seconds.
- **After `/compact`:** it drops to the post-compact size right away, using the compaction record. It does not wait for Claude's next reply.
- **Model switches:** each session uses its own model's thresholds. After `/model`, the switch applies right away: Claude Code prints *"Set model to …"* immediately, and WhyLimit reads that line without waiting for Claude's next reply.
- **Red alert:** the first time a conversation turns red, a notification offers **Copy /compact** and **Copy hand-off**. It does not repeat until the conversation drops below red and crosses it again, and the status bar keeps updating while it is open.
- **Near a limit:** when the 5-hour limit reaches 80%, or the weekly limit 90%, the text adds it, for example `Chat: 87k · 5h 84%`.
- **Tooltip:**
  - The thresholds in use and where they come from (default, learned for this model, or set in Settings).
  - Current 5-hour and weekly limit percentages, and today's usage against a steady daily pace.
- **Click** opens the panel.

## The panel

### Header

| Element | What it does |
|---|---|
| **Show:** *project name* / *All projects* | Analyze only the open project's sessions, or every project. A long project name is shortened with "…"; hover to see it in full |
| **Last 1 / 7 / 30 days** | Period of the analysis. A different value saved in `whylimit.days` (e.g. 14) is shown as an extra button |
| Summary line | For example *"my-app, last 7 days: 30 conversations · 3,290 Claude replies"* |
| **Updated N min ago** and **↻** | Age of the data on screen, and a manual refresh |
| **English / Tiếng Việt** | Switch the language |

All analysis runs on a background thread, so VS Code stays responsive while the panel loads. The panel also refreshes itself in the background when it is visible and its data is more than 5 minutes old. WhyLimit checks this when you switch back to the panel, and every 15 seconds while the VS Code window is focused. A background refresh keeps the selected tab and the scroll position.

### Overview

- **Verdict**: one sentence naming the biggest problem (or saying usage looks healthy), plus an estimated saving when it is at least 5%.
- **What to do**: up to five ranked suggestions with copy buttons; see [Suggestions and action buttons](#suggestions-and-action-buttons).
- **Usage health**: five cards, each marked **OK**, **Watch** or **Fix**. A card that is not OK also shows an everyday analogy, and every card has a small technical note.

  | Card | Measures | Watch from | Fix from |
  |---|---|---|---|
  | Conversations too long | Share of usage spent re-reading conversations at or above the red threshold | 15% | 30% |
  | Start-up cost per session | Average size of a new session before you type anything | 30k tokens | 60k tokens |
  | Using the strongest model | Share of usage on Opus / Fable | 30% | 60% |
  | Background helpers | Share of usage from subagents | 20% | 40% |
  | Long replies | Share of usage spent on text Claude writes, including the part spent thinking (shown separately) | 20% | 35% |

- **Quota**: the 5-hour and weekly limits, and today's pace; see [Quota](#quota-5-hour-and-weekly-limits).
- **Trend**: change against the previous period of the same length ("flat" below ±5%), and the costliest session of the period.
- **Costliest sessions**: the top three, with share, peak length and date.
- **Usage chart**:

  | Period | Shows |
  |---|---|
  | 1 day | 25 hourly bars for the last 24 hours, labelled every 3 hours |
  | 7 days | One bar per day, labelled with weekday and date |
  | 30 days | One bar per day, grouped by week with a gap between weeks, labelled on Mondays |

  Each bar's % is its share of the whole period. With 30 days only the busiest bar and today show a %; hover any bar for its value. The busiest bar is orange. The bar still in progress (today, or this hour) is faded, so it isn't read as "low".
- **Technical details** (collapsed): usage by token type, re-read cost by conversation length, who put content into the conversation (top-down drivers), and breakdowns by model, main vs helper agents, skill, MCP server and session.

### Culprits

- **Start-up cost breakdown**: what a new session loads before your first message. It is read from the real first request of the newest session: tool definitions, instruction files (each CLAUDE.md, rules and memory file listed separately), skills, MCP servers, agent types, Claude Code's own instructions and environment info. Each group explains what you can do about it.
- **Costliest commands**: shell commands ranked by context cost (output size × number of later turns that carry it), with runs, average output and the share of runs already limited with `head`, `tail` or `grep`. Below 50% limited is highlighted.
- **Reminder hook**: turn the Bash reminder hook on or off, and see how many times it fired; see [Reminder hook](#reminder-hook).
- **Repeated work**: the same file read three or more times in one session, or the same command run three or more times with sizeable output, with the tokens repeated.
- **Model by type of work**: share of usage from routine skills (commits, PRs, docs; configurable) and how much of it ran on Opus / Fable, with the estimated saving from using Sonnet for them.

### Sessions

- **Hand-off**: two ways to continue in a fresh session (`/clear`) without carrying the whole history:
  - **Copy hand-off**: a summary assembled from transcript facts (title, git branch, last four requests, up to 15 edited files). Free, but not written by AI, so review it before pasting.
  - **Ask Claude to write it**: copies a request to paste into the long session. Claude replies with a short note (goal, decisions, current state, files changed, open items, next steps) that you paste into the new session. Better written, at the cost of one more reply in the long conversation.
- **Session replay**: pick one of the ten costliest sessions to see its conversation length turn by turn.
  - Yellow and red guide lines: that session's thresholds.
  - Dashed vertical lines: compactions; red ones are compactions Claude did automatically.
  - Numbered markers: the six biggest jumps, each listed below with its cause (a command, a file read, Claude's own message, a helper agent…).

### Progress

- **Effect of changes you made**: before/after for each tracked suggestion; see [Tracking the effect of a change](#tracking-the-effect-of-a-change).
- **Usage by week**: weekly totals from WhyLimit's own daily summaries, and Claude Code's history retention with the **Keep 90 days of history** button; see [Long-term history](#long-term-history).
- **Weekly report**: export the last 7 days as Markdown.

## Suggestions and action buttons

Suggestions are ranked and limited to five. Every copy button produces text you can paste straight into Claude Code's chat box.

| Suggestion | Shown when | Button copies |
|---|---|---|
| Compact or clear conversations earlier | The "Conversations too long" card is not OK, or Claude auto-compacted at least twice in the period (the card then says how many times and at what length) | `/compact` |
| Keep Claude's replies shorter | Claude's own messages are one of the top 5 context drivers with at least 12% | A request (see below) |
| Limit long command output | Shell command output is a top-5 driver with at least 12% | A request (see below) |
| Read files selectively | File reads are a top-5 driver with at least 12% | A request (see below) |
| Reduce start-up cost | Start-up is a top-5 driver with at least 12% and its card is not OK | `/mcp` |
| Turn off MCP server *X* | That server is a top-5 driver with at least 12% | `/mcp` |
| Start a fresh session for new work | Content left over after compaction or resume is a top-5 driver with at least 12% | (no button; points to the hand-off) |
| Ask helper agents for short reports | Helper agent results are a top-5 driver with at least 12% | (no button) |
| Use a lighter model for simple work | The "strongest model" card is not OK | `/model` |
| Run routine work on Sonnet | Routine skills on Opus / Fable would save at least 1% | `/model` |

**Copy request** buttons copy a message asking Claude to add the rule to your personal `~/.claude/CLAUDE.md`. Claude creates the file if needed, keeps what is there, and skips the rule if an equivalent one already exists. The rule then applies to every project. To put it in a project's CLAUDE.md instead, edit the text before sending.

## Tracking the effect of a change

- **I did this**: press it on a suggestion after you have actually done it. WhyLimit records the time and starts tracking. It does not apply anything for you and cannot check that you did it.
- **Automatic detection**: WhyLimit also marks a suggestion as done by itself. The card then shows *Detected as done · tracking the effect*, and Progress marks the item *auto-detected*. This happens when:
  - its rule is already in `~/.claude/CLAUDE.md`, `<project>/CLAUDE.md` or `<project>/.claude/CLAUDE.md` (for the replies, command output and file read rules). The copy request asks Claude to keep a marker at the end of the rule (for example `<!-- whylimit:bash -->`), so a rule saved that way is recognised exactly. Rules without the marker are recognised by their wording. The tracking date is the file's last change;
  - an MCP server it suggested turning off is in Claude Code's own list of servers turned off for this project (`/mcp` stores it in `~/.claude.json`), or no longer appears in the newest session's start-up. The tracking date is that session's start when known, otherwise the moment it was detected.
- **Before/after** (Progress tab):
  - It compares the 7 days before the tracking date with the period since (up to 30 days), using the measure the suggestion targets. For example, the share of usage at or above the red threshold for *compact*, or the average start-up size for *start-up cost*.
  - The result is **Better**, **Worse** or **Same** (under 10% relative change), with the two values and the number of Claude replies behind each.
  - With fewer than 30 replies on either side, it shows **Not enough data** instead of a verdict.
  - The measures are shares or averages, so a short and a long period compare fairly.
  - It needs at least one day of data after the tracking date.
  - When Claude Code has already deleted the transcripts of the "before" week, WhyLimit uses its stored daily summaries for that week instead.
- **Stop tracking** removes an item. An auto-detected item you remove is not added back.

Before/after compares periods in which you did different work, so read it as a signal, not proof.

## Quota: 5-hour and weekly limits

Claude's usage limit has two windows: a **5-hour** window that starts with your first message and resets 5 hours later, and a **weekly** window with a fixed reset time. Both are account-wide: they include usage from claude.ai and other machines, not only Claude Code here.

### Real figures from Claude Code

Claude Code fetches your limit percentages from Anthropic and caches them in `~/.claude.json` (`cachedUsageUtilization`), with the time of the fetch and each window's reset time. WhyLimit re-reads that cache whenever it changes, so no setup is needed. The Quota section shows, for each window:

- **the % used**: the real figure, plus WhyLimit's estimate of what you have used since that figure was fetched. For example *"about 56% (real 43% at 13:37, plus usage since)"*;
- **the reset time** and the time left;
- for the weekly window: today's usage against a steady pace of 1/7 per day, and whether the limit lasts until the reset at the current rate.

When a window has reset since the last real figure, WhyLimit counts usage from the reset until Claude Code fetches a new figure.

### How the estimate works

Every new real figure is stored as a **comparison point** (in VS Code's extension storage, for 30 days). For each point WhyLimit takes the cost of all requests inside that window up to the fetch time (all projects and extra data folders) and divides it by the %, which gives an estimate of the window's full budget. The budget used is the median of the last 8 points. With three or more points the section also shows how much they disagree (*"Accuracy: 6 comparisons differ by about ±8%"*). A point below 5%, or one whose window starts before the oldest transcript, is skipped.

Because the real figure is account-wide while WhyLimit only sees this machine's Claude Code (and extra data folders), usage elsewhere shows up as a smaller estimated budget. It cannot be separated out.

### Without real figures

If the cache is missing (for example older Claude Code versions or API-key setups):

- **5-hour block**: WhyLimit rebuilds 5-hour blocks from request timestamps over the last 14 days and compares the current block with your **heaviest** and your **median** block. A red bar and a warning appear at 80% of the heaviest block or twice a median one. This needs at least three past blocks.
- **Weekly**: run `/usage` in Claude Code, then **WhyLimit: Calibrate with /usage** (or the button in the Quota section) and enter the %. A typed figure is a comparison point with a rolling 7-day window. After 5 days without a new figure, the section reminds you to enter one again.

You can also type a figure when real figures exist; WhyLimit asks first, because it is usually not needed.

## Long-term history

Claude Code deletes transcripts older than `cleanupPeriodDays` (30 days by default), so detailed analysis can never look further back than that.

- **Daily summaries:** once a day, in the background (about a minute after VS Code starts, then every 6 hours if needed; on the very first panel load, right away, so the weekly chart is not empty), WhyLimit stores a small summary of every complete day still covered by transcripts in `~/.claude/whylimit/daily.json`. It holds each project's daily cost and the figures the before/after measures need, and takes about 20 KB per month. A stored day is never recomputed.
- **What uses them:**
  - **Usage by week** in the Progress tab: up to 26 weeks, as % of the weekly limit when quota figures exist, otherwise relative to the busiest week. A week with fewer than 7 stored days is faded.
  - **Before/after**, when the transcripts of the "before" week are gone.
- **Keep 90 days of history:** when Claude Code keeps fewer than 60 days, the Progress tab offers this button (also the command **WhyLimit: Keep 90 Days of Claude Code History**). It asks for confirmation, backs up `~/.claude/settings.json`, and sets `"cleanupPeriodDays": 90`. Transcripts then take more disk space.

## Conversation-length thresholds

The yellow and red thresholds drive:

- the status bar colour and the red alert;
- the "Conversations too long" card and the *compact* suggestion;
- the estimated saving;
- the guide lines in session replay;
- the length buckets in the technical details.

They flag **cost**, not a full context window. Every turn re-reads the whole conversation, so a 300k conversation costs about three times a 100k one, whatever the model's window. A larger window therefore never raises the thresholds.

For each model, WhyLimit uses the first of these that applies:

1. **Your setting**: `whylimit.contextWarnK` (yellow) and `whylimit.contextAlertK` (red), in thousands of tokens, when not `0`.
2. **Learned from your history**: when Claude auto-compacts, the transcript records how long the conversation was. WhyLimit takes the median of these points per model over the last 30 days (all projects; the model is the one behind the last reply before the compaction). It uses yellow = min(100k, 50% of that point) and red = min(150k, 75% of it).
3. **Default**: 100k yellow, 150k red.

Examples:

| Model auto-compacts at | Yellow | Red | Source |
|---|---|---|---|
| ~120k | 60k | 90k | Learned |
| ~225k | 100k | 150k | Default (the learned values would be higher, so they are capped) |
| Never auto-compacted yet | 100k | 150k | Default |

- **No model table:** WhyLimit learns from your history instead, so there is nothing to update when new models appear. A model is only adjusted after it has auto-compacted at least once.
- **Which model is used where:**
  - The status bar uses the model of the current session's latest reply, so after `/model` it switches with Claude's next reply.
  - The analysis applies each request's own model.
  - Panel labels use the model that cost the most in the period.
- **Not a fixed point:** Claude Code does not always auto-compact at the same length, even for the same model in the same session. For example, one session auto-compacted at 210k and later reached 505k without auto-compacting. That is why the defaults are never raised, and why you should not wait for auto-compaction: use `/compact` once the status bar turns red.
- **Tooltip:** it mentions auto-compaction only when the thresholds were lowered because of it, with the range seen (*"Yellow from 60k, red from 90k (lowered: this model has auto-compacted at ~120k)"*).
- **Refresh:** learned points are refreshed at most every 30 minutes.
- **Manual values:** the red threshold is always kept at least 10k above the yellow one.
- **Check the values in use:** hover the status bar item.

### Changing the thresholds

- **Settings UI:** press `Cmd+,`, search for `whylimit`, and set **Context Warn K** and **Context Alert K**. `0` means automatic.
- **settings.json:** run **Preferences: Open User Settings (JSON)** and add:

  ```json
  "whylimit.contextWarnK": 60,
  "whylimit.contextAlertK": 90
  ```

Changes apply immediately, without a reload.

## Reminder hook

`src/hooks/bash-guard.ts` (shipped as `dist/hooks/bash-guard.js`) is a Claude Code `PostToolUse` hook for the `Bash` tool.

- **When it fires:** a command prints more than `WHYLIMIT_BASH_LIMIT` characters (environment variable, default 20000, about 6k tokens).
- **What it does:** it adds a short note for Claude (`additionalContext`) saying how large the output was and asking it to limit output on similar commands (`| tail -50`, `| head -50`, `grep`, a quiet flag).
- **Log:** each event goes to `~/.claude/whylimit/guard.log`. The Culprits tab shows the count.
- **Requires Node.js.** When you enable the hook, WhyLimit looks up `node` through your login shell (VS Code started from the Dock has a shorter `PATH`). Without it, it says so and changes nothing. With it, the hook entry uses the absolute path of `node`, so it works whatever `PATH` Claude Code runs it with.
- **Safe by design:** it never blocks, changes or truncates a command, and any error inside the hook is ignored.

**Enable** (Culprits tab or **WhyLimit: Enable Reminder Hook**):

1. Asks for confirmation.
2. Backs up `~/.claude/settings.json` to `settings.json.bak-whylimit-<timestamp>`.
3. Adds one `PostToolUse` entry without touching your other hooks.

**Disable** removes only that entry, again after a backup. Changes apply to Claude Code sessions started after the change.

## Weekly digest and export

- **Weekly digest:** every 7 days a notification summarizes the week (verdict and trend) with **Open** and **Export** buttons. The first run after installing only starts the clock.
- **Export** (**WhyLimit: Export Report**, or the Progress tab) saves a Markdown report. The default file is `~/Documents/whylimit-YYYY-MM-DD.md`. It contains:
  - the verdict, estimated saving, trend and quota;
  - the health cards and suggestions;
  - the top context drivers, the start-up breakdown and the costliest commands;
  - the five costliest sessions.

  Session titles are replaced by "Session 1, 2…" unless `whylimit.exportSessionTitles` is on.

## How the numbers are computed

### Cost model

Each request is costed in **API-price-equivalent dollars**, from the price table Claude Code caches in `~/.claude.json` (`additionalModelCostsCache`, $ per million tokens per model):

| Token type | Example (Opus 5.5 / Sonnet 5.5) |
|---|---|
| Fresh input | $4 / $2 |
| Cache write, 5-minute lifetime | $5 / $2.50 |
| Cache write, 1-hour lifetime | $8 / $4 |
| Cache read (re-reading the conversation) | $0.20 / $0.10 |
| Output (text Claude writes, including thinking) | $20 / $10 |

- Cache writes are split by their real lifetime (`usage.cache_creation`), because a 1-hour write costs 1.6 times a 5-minute one. Claude Code usually writes 1-hour cache.
- Thinking (`usage.output_tokens_details.thinking_tokens`) is counted as output and also reported separately on the "Long replies" card.
- A model id is matched exactly, then with or without a date suffix, then by family (the newest Opus, Sonnet, Haiku or Fable entry in the table).
- Without a price table, WhyLimit falls back to fixed Sonnet-like prices ($3 / $3.75 / $6 / $0.30 / $15) times a family multiplier (Haiku ⅓, Sonnet 1, Opus and Fable 5/3).

Whether Anthropic's subscription limits follow API prices exactly is not published. The real-figure comparison points above absorb any constant difference.

### Two views of the same usage

- **Bottom-up**: every request's cost is summed per dimension: token type, model, main vs helper agent, skill, MCP server, session, day and hour. Dimensions overlap (one request can belong to a skill and an MCP server at once).
- **Top-down**: *who put content into the conversation, and how long was it carried?*
  - Each turn's growth in context is split between Claude's own previous message and that turn's tool results, weighted by each result's size. When no tool ran, the growth is your message.
  - The first turn of a session is the **start-up** (baseline). The first turn after a compaction is **left over after compaction**.
  - Each piece is charged once when written and again on every later turn until the next compaction, which is why large outputs early in a long session are so expensive.

### Other calculations

- **Start-up breakdown**: taken from the newest session's `api-request-shape` / `api-request-blob` records. Each part's share of characters is scaled to the real token count of the first request.
- **Compactions**: taken from `compact_boundary` records (`trigger`: `manual` for `/compact`, `auto` when Claude compacts by itself). A context drop of more than 40% without such a record (older transcripts, resumes) still starts a new segment for the top-down view but is not counted as a compaction.
- **Estimated saving**: the cache-read cost above the yellow threshold. A rough figure for "what if conversations were compacted at the yellow line".
- **Routine work on Sonnet**: the saving is the request's cost minus the same tokens at Sonnet prices.
- **Format check**: if most recent replies lack the usage fields WhyLimit needs, or `~/.claude.json` has none of the fields it reads, the panel shows a warning at the top instead of silently wrong numbers.
- **Duplicates**: a request that appears in several files (resumed sessions, helper transcripts) is counted once.
- **Verdict and card thresholds** (`LIMITS` in `report.js`) and the 12% driver cut-off for suggestions are judgment calls, not official figures.

## Commands

| Command | What it does |
|---|---|
| `WhyLimit: Show Insights` | Open the panel (also: click the status bar item) |
| `WhyLimit: Calibrate with /usage` | Type the weekly % from `/usage` as a comparison point; only needed when Claude Code's real figures are missing |
| `WhyLimit: Copy Hand-off for Current Session` | Copy the hand-off text of the latest session to the clipboard |
| `WhyLimit: Export Report` | Save the report as a Markdown file |
| `WhyLimit: Enable Reminder Hook` | Add the Bash reminder hook to `~/.claude/settings.json` |
| `WhyLimit: Disable Reminder Hook` | Remove it |
| `WhyLimit: Keep 90 Days of Claude Code History` | Set `cleanupPeriodDays` to 90 in `~/.claude/settings.json`, with a backup |

## Settings

| Setting | Default | Description |
|---|---|---|
| `whylimit.days` | `7` | Period of the analysis. The panel buttons set 1, 7 or 30 |
| `whylimit.scope` | `workspace` | `workspace` (only the open project's sessions) or `all` |
| `whylimit.language` | `en` | `en` or `vi` |
| `whylimit.contextWarnK` | `0` (automatic) | Yellow threshold in thousands of tokens; also the base of the estimated saving |
| `whylimit.contextAlertK` | `0` (automatic) | Red threshold in thousands of tokens: red status, alert, "Conversations too long" card and *compact* suggestion |
| `whylimit.extraDirs` | `[]` | Extra folders to read, each a copy of another machine's `~/.claude/projects` (synced by a cloud folder or `rsync`). They count toward usage, trends and quota but never drive the status bar. Projects are matched by folder name; `~` is expanded |
| `whylimit.routineSkills` | `create-commit`, `create-pull-request`, `sync-docs`, `build-release`, `commit`, `commit-push-pr` | Skills counted as routine work in "Model by type of work" |
| `whylimit.exportSessionTitles` | `false` | Include session titles in exported reports |

## What WhyLimit writes, and privacy

WhyLimit only reads transcripts. It makes no network requests. It writes in these places only:

| Where | What | When |
|---|---|---|
| VS Code extension storage | Tracked suggestions, dismissed auto-detections, last weekly digest time, quota comparison points (time, %, reset time; 30 days) | When you track or untrack, when Claude Code caches a new limit figure, when you type one, and weekly |
| VS Code user settings | `whylimit.*` values (period, scope, language) | When you use the panel controls |
| `~/.claude/whylimit/daily.json` | Daily summaries per project folder: cost and before/after figures, no titles or content | Once a day, in the background |
| `~/.claude/settings.json` (+ a timestamped backup) | One `PostToolUse` hook entry, or `cleanupPeriodDays` | Only when you enable or disable the reminder hook, or press Keep 90 days of history |
| `~/.claude/whylimit/guard.log` | One line per large command output (time, session id, size, first 200 characters of the command) | Only while the reminder hook is on |
| The file you choose | The Markdown report | Only when you export |

Copy request buttons ask *Claude* to edit `~/.claude/CLAUDE.md`. WhyLimit itself never edits CLAUDE.md files.

From `~/.claude.json` WhyLimit reads only the price table and the cached limit figures. It never stores the account identifier that sits next to them.

## Code layout and data source

| File | Purpose |
|---|---|
| `src/analyzer/` | Transcript analysis, one concern per file: `parse.ts` (reader, cached per file by modification time), `pricing.ts`, `limits.ts` (per-model thresholds, learning from auto-compactions), `requests.ts` (bottom-up cost), `attribution.ts` (top-down: who put the context there; commands, reads, repeats), `baseline.ts` (start-up breakdown), `classify.ts`, `tools.ts`, `roots.ts`, `session.ts` (current conversation size, hand-off facts), `analyze.ts` (puts it together); `index.ts` keeps the public API |
| `src/report.ts` | Turns analyzer numbers into a language-neutral report: health cards, verdict, suggestions, culprits, trend, quota, usage chart data, 5-hour blocks, before/after measures |
| `src/i18n/` | All user-facing text: `texts.ts` (the shape every language must have), `vi.ts` and `en.ts` (both typed `Texts`, so `npm run typecheck` fails when they drift apart; `test/i18n.test.ts` checks the objects too), `common.ts` for language-neutral entries, `helpers.ts` for formatting |
| `src/render.ts` | The webview (header, four tabs, styles, client script) and the Markdown export |
| `src/extension.ts` | VS Code entry point: creates the classes below and wires them together (`activate`/`deactivate`, timers, command registration) |
| `src/ext/` | The VS Code side, one class per concern: `EngineClient` (calls `engine.ts` on the worker thread), `Store` (globalState: comparison points, tracked suggestions), `Insights` (the analysis the panel, export and digest show), `Panel` (webview and its messages), `StatusBar`, `Commands` (calibrate, export, hand-off, reminder hook, history retention), `Notices` (welcome, weekly digest); `config.ts` reads the settings |
| `src/engine.ts` | Everything that reads data, without VS Code: panel computation, status bar sessions, quota, "done" detection, before/after, format check, daily summaries |
| `src/worker.ts` | Runs `engine.ts` on a background thread; the extension falls back to running it directly if a thread cannot start |
| `src/claude-state.ts` | Reads Claude Code's cached price table and limit figures from `~/.claude.json`, and `cleanupPeriodDays` from `~/.claude/settings.json` |
| `src/quota.ts` | Budget estimates from comparison points, live % for the 5-hour and weekly windows, pace (pure functions) |
| `src/history.ts` | Daily summaries in `~/.claude/whylimit/daily.json`: fill, merge, ranges, weekly totals |
| `src/settings.ts` | Claude Code's `settings.json`: add/remove the reminder hook (with backup), retention; no VS Code import |
| `src/paths.ts`, `src/constants.ts` | Every `~/.claude` path in one place; shared time units and ranking |
| `src/types.ts` | The shapes of the data that flow between modules (report, analysis result, settings, worker messages…) |
| `src/ui/` | The panel's stylesheet (`page.css`), browser script (`client.js`, plain JavaScript: it runs in the webview) and the Markdown export |
| `src/hooks/bash-guard.ts` | The reminder hook |
| `scripts/build.ts` | `npm run build` / `watch`: esbuild bundle into `dist/` (what the `.vsix` ships) |
| `tsconfig.json` | `npm run typecheck`: TypeScript checks `src`, `test` and `scripts` in `strict` mode, emits nothing |
| `scripts/install-local.ts` | `npm run install-local` / `uninstall-local`: link and register this folder in VS Code |
| `eslint.config.ts` | Lint rules for `npm run lint` (ESLint recommended plus a few strict ones; typescript-eslint for `.ts`, no `!` non-null assertions outside tests) |
| `.github/workflows/ci.yml` | CI: `npm run check` and `npm run build` on push and pull requests |
| `test/` | Unit tests and the fake-transcript builder they use; `test/integration/` runs WhyLimit inside a real VS Code |

**Data source.** WhyLimit reads `~/.claude/projects/<project>/*.jsonl` (plus any `whylimit.extraDirs`), including `subagents/`, and never loads data older than 60 days. It uses these fields and records:

- per request: `message.usage` (including `cache_creation` and `output_tokens_details`), `message.model`, `isSidechain`, `attributionSkill`, `attributionMcpServer`, `requestId`, `sessionId`, `timestamp`, `gitBranch`, `cwd`;
- tool activity: `tool_use` inputs and `tool_result` sizes;
- your prompts: user messages with `origin.kind = human`;
- model switches: local command output *"Set model to `<id>`"* written by `/model`;
- session records: `ai-title`, `api-request-shape`, `api-request-blob`, and `system` records with `subtype: compact_boundary` (`compactMetadata.trigger`, `preTokens`, `postTokens`).

From `~/.claude.json` it reads `additionalModelCostsCache` (prices), `cachedUsageUtilization` (`fetchedAtMs`, `five_hour` and `seven_day` with `utilization` and `resets_at`), and per project `disabledMcpServers` / `disabledMcpjsonServers`. From `~/.claude/settings.json` it reads `cleanupPeriodDays`.

These are internal Claude Code formats and may change without notice. Every one of them is optional: when a field is missing, WhyLimit falls back as described above.

## Tests

```bash
cd ~/.claude/tools/whylimit
npm test
```

**Unit tests** use Node's built-in test runner (Node 18 or newer) and a temporary fake home folder with generated transcripts, so they never read or change your real `~/.claude`. They cover pricing (1-hour cache, thinking, fallback), compaction counting, daily summaries matching the full analysis, learned and manual thresholds, quota estimates and resets, 5-hour blocks, history storage, extra data folders, transcript retention, `/model` switches, parallel sessions with their own thresholds, "done" detection (marker, wording, MCP settings), before/after sample sizes, and the format check. They also render the whole panel (all four tabs, both languages, 1/7/30 days, with and without a project) and the Markdown export from a rich fake history, and fail if any text contains `undefined` or `NaN`.

**Integration test** (macOS, installed VS Code):

```bash
npm run test:integration
```

It starts a separate VS Code instance from the VS Code already installed (nothing is downloaded), with a temporary profile and no other extensions, loads WhyLimit from this folder, and checks that the extension activates, its commands exist, the panel renders from your real data on the background thread, and the status bar gets a text. A test window opens briefly. Your normal profile, settings and extensions are not touched; your `~/.claude` data is only read. On another install or platform, set `VSCODE_PATH` to the VS Code executable.

## Known limitations

- **Estimates.** Costs are API-price equivalents from local transcripts, not Anthropic's own accounting of your limits. Real limit figures come from Claude Code's cache and are only as fresh as its last fetch; the part added since is an estimate.
- **What WhyLimit sees.** Only Claude Code on this machine plus any extra data folders. Usage on claude.ai or elsewhere is included in the real limit figures but cannot be broken down.
- **Internal formats.** Transcripts and `~/.claude.json` are undocumented Claude Code formats. A change can break or skew parts of the analysis; the tests catch changes in WhyLimit, not in Claude Code.
- **History depth.** Detailed analysis only covers the days Claude Code keeps (30 by default). Daily summaries start on the day WhyLimit first runs; they cannot recover days already deleted.
- **Approximations.** Tool output tokens are estimated from characters (÷ 3.5), and splitting context growth between causes is approximate.
- **Thresholds.** Learned thresholds only adjust a model after it has auto-compacted at least once; there is no model table to know a new model in advance.
- **Before/after** compares periods with different work: a signal, not proof.
- **Auto-detection** of "done" relies on recognizable wording in CLAUDE.md files and on the newest session's start-up. Stop tracking an item if it is wrong.
- **Extra data folders** are matched to the open project by folder name only.
- **Hand-off** is assembled from transcript facts, not written by AI; review it before pasting.
- **Speed and memory.** The first analysis of a large history (around 700 MB) takes about 2 seconds; the status bar shows its first figure after that. It runs on a background thread, so VS Code stays responsive (the extension host's event loop was delayed by at most ~30 ms in tests), and later runs reuse the per-file cache. Transcripts are read in 1 MB chunks, so memory peaks around 300 MB for that history instead of the size of the largest file times several; once the thread is idle, WhyLimit hands the leftover memory back to the system, which leaves it at about 140 MB. The cache lives in memory, so it is rebuilt after VS Code restarts.
- **Reminder hook** changes apply to Claude Code sessions started afterwards.
- **Platforms.** Developed and tested on macOS (unit and integration tests). Linux and Windows are untested.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Status bar shows only `WhyLimit` | No session was active in the last 10 minutes. Start or continue a Claude Code session in this folder |
| Status bar still shows the size from before `/compact` | Run **Developer: Reload Window** to load the current version, which reads the compaction record |
| New settings (e.g. Context Warn K) are missing in Settings | Reload the window after updating the extension |
| The panel looks outdated after editing the code | Reload the window. Code changes are only picked up on reload |
| Quota % differs from `/usage` | The real figure is from Claude Code's last fetch; the part added since is WhyLimit's estimate. A new fetch (for example running `/usage`) corrects it |
| Quota section says there are no figures | Claude Code has not cached limit figures yet. Run `/usage` in Claude Code once, or type the % with **Calibrate with /usage**. The status bar tooltip says the same (*Limits: no figures yet*) |
| Quota section says Claude Code is not signed in | `~/.claude.json` has no Claude account record, which usually means an API key. API keys have no 5-hour or weekly limit; WhyLimit's costs are then your real spend. If you are in fact signed in, run `/usage` once |
| The panel says there is no Claude Code history | Nothing was found in `~/.claude/projects` or the extra data folders. Use Claude Code for a while, or add copied folders with the **Open Settings** button (`whylimit.extraDirs`) |
| `npm run install-local` says a folder is a regular folder | WhyLimit was installed from a `.vsix`. Uninstall it from the Extensions view, then run the script again |
| Usage by week says there is not enough data | At least two weeks with daily summaries are needed. They are built on the first panel load and then once a day; days Claude Code already deleted cannot be recovered |
| "Not enough history" in the 5-hour block | Fewer than three past 5-hour blocks in the last 14 days |
| A suggestion shows *Detected as done* although you didn't do it | A CLAUDE.md file contains matching wording, or an MCP server was missing from the newest session's start-up. Press **Stop tracking** in Progress; it will not come back |

## License

MIT. See `LICENSE`.
