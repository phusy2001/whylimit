# Changelog

All notable changes to WhyLimit are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/), and versions follow [Semantic Versioning](https://semver.org/).

## [1.3.0] - 2026-12-03

### Added

- Cross-check with Claude Code's own per-session cost record (`cost-state`): a warning when WhyLimit's tokens or costs drift more than 15% from it, and a middle price source (derived from it) for models missing from the price table.
- Format warnings for a missing price table, for a large share of cost priced with fixed fallback prices, and for models whose price Claude Code itself does not know. Warnings carry the Claude Code version and any unknown usage fields. The markdown export now includes format warnings.
- "Not explained by this computer": the part of the real 5-hour or weekly figure that local use does not account for (claude.ai, other computers, estimation error), once there are enough real figures.
- Signed-in users see the real quota as the headline and costs labelled as an API-price equivalent; API-key users see an estimated API cost, with a note when it matches Claude Code's own estimate.
- Glossary for translators (`docs/i18n-glossary.md`) and a script to anonymize a transcript into a test fixture (`scripts/anonymize-transcript.ts`).

### Fixed

- A UTF-8 byte-order mark at the start of a transcript dropped its first record (and a first-line session title).

### Changed

- CI can be run by hand (`workflow_dispatch`).
- CI runs the integration suite in a real VS Code (downloaded with `@vscode/test-electron`) on Linux, macOS and Windows, plus the oldest supported VS Code (1.85.0) on Linux, with a fixture home.
- Tests: versioned fixtures of real record shapes, cross-platform cases (CRLF, BOM, Windows-style paths, non-ASCII home folder), end-to-end checks from engine to panel and export.

## [1.2.2] - 2026-12-02

### Fixed

- The README screenshot now loads on the extension page in VS Code: it links directly to `raw.githubusercontent.com` instead of a `github.com/.../raw/HEAD/...` URL that redirects.

## [1.2.1] - 2026-12-02

### Fixed

- Changes to `~/.claude.json` made within the same timestamp tick (common on Windows) could be missed, so the format check and prices were read from stale data. The cache now also compares the file size.

### Changed

- `npm test` works on Windows shells (the test file list is built by `scripts/run-tests.ts` instead of a shell glob).
- CI uses the Node 24 releases of `actions/checkout`, `actions/setup-node`, `actions/upload-artifact` and `softprops/action-gh-release`.

## [1.2.0] - 2026-12-02

### Added

- **Spike warning.** When today costs at least 2.5× the median of the last two weeks' active days (and more than any of them), the Overview says so and a notification appears once a day.
- **By project.** In the all-projects view, the costliest projects with their share and how each moved against the previous period.
- **Languages:** Japanese, Simplified Chinese and Spanish, with a language picker in the panel header (`whylimit.language` accepts `en`, `vi`, `ja`, `zh-CN`, `es`). English is now the fallback for an unknown value.
- **Demo data and screenshots:** `npm run demo` opens VS Code on a made-up history; `npm run screenshots` regenerates the README images.
- Marketplace metadata (icon, categories, banner, repository links), community files (`CONTRIBUTING.md`, `SECURITY.md`, issue and pull request templates) and a tag-driven release workflow (GitHub Release, Visual Studio Marketplace, Open VSX).

### Changed

- CI runs on Linux, macOS and Windows (Node 20, plus Node 22 on Linux), audits runtime dependencies and builds the `.vsix`.
- The transcript reader also accepts JSON with spaces after colons, so a cosmetic change in Claude Code's files no longer empties the report. A record with an unreadable timestamp is now skipped instead of counted, and a `~/.claude.json` holding `null` or a list no longer throws.
- Windows: backslash paths in the edited-files list and the short path display; the test home folder also sets `USERPROFILE`.
- `npm run package` uses `@vscode/vsce` from devDependencies instead of `npx --yes`.

## [1.1.2] - 2026-12-02

No change to what the extension shows or does: this release is about maintainability. Analysis results, the panel HTML and the Markdown export were compared with the previous build on real data and match.

### Changed

- **Source is TypeScript.** Everything in `src/`, `test/`, `scripts/` and the ESLint config is `.ts`; only the webview script `src/ui/client.js` stays JavaScript, because it runs in the browser.
- **Strict TypeScript.** `tsc` runs with `strict: true` (null checks included). Suggestions and health cards are unions by kind, the 5-hour block and the quota windows have narrower types, shared guards (`isLive`, `isPaced`, `actionKey`) replace scattered `x && x.y` checks, and `vi` and `en` must both satisfy one `Texts` interface, so a missing or extra text is a compile error. No `!` non-null assertions are left in `src/` (ESLint enforces it).
- **Smaller modules.** All sources live in `src/`. `analyzer.js` is split into `src/analyzer/` (14 files), `i18n.js` into `src/i18n/`, settings and reminder-hook logic into `settings.ts`, and shared paths and constants into `paths.ts` and `constants.ts`. `extension.ts` is now a thin entry point; the VS Code side is split into classes in `src/ext/`: `EngineClient`, `Store`, `Insights`, `Commands`, `Panel`, `StatusBar`, `Notices`.
- **Development:** esbuild bundles the extension, the worker and the hook into `dist/` (that is what the `.vsix` ships); tests and scripts run through `tsx`. `npm run check` runs lint, typecheck and tests together, `npm run coverage` shows test coverage, and `npm run package` runs `check` first. A GitHub Actions workflow runs `check` and the build on every push and pull request. `tsconfig.json` uses bundler module resolution (the old `node10` setting is deprecated in TypeScript 6).

### Added

- **More tests** (31 to 40): the whole panel (every tab, both languages, 1/7/30 days, project and all projects, drill-down, tracked suggestions, quota), the Markdown export, and every quota and suggestion text in both languages. Line coverage of the unit tests went from 81% to 97%.

## [1.1.1] - 2026-12-02

### Changed

- **Status bar goes idle after 10 minutes** without writes to any session, instead of 2 hours. It no longer shows the size of a session that was closed a while ago.

## [1.1.0] - 2026-12-02

### Added

- **ESLint** (`npm run lint`, `eslint.config.js`). `npm run package` runs the lint and the unit tests before building the `.vsix`.
- **Simple, repetitive work without a skill**: a short session (up to 8 replies, barely growing, no helper agents) now counts as simple work in *Model by type of work*, shown as its own row. Before, only the skills in `whylimit.routineSkills` counted, so the section was empty unless you used skills like `create-commit`. A request that has a skill is still decided by that list.

### Changed

- **Expensive vs. lighter model is decided by price, not by name.** WhyLimit reads the price table, takes the cheapest non-small model line (for example Sonnet, not Haiku) as the reference, and treats a model priced at least 1.5× higher as expensive. Model names and the price ratio in the text (for example "Opus, about 2.0× pricier than Sonnet") now come from your data instead of being hard-coded as Opus/Fable/Sonnet and "1.7×". New models are picked up without an update. Daily summaries saved by earlier versions keep working.
- **Less developer-centric wording.** "Routine work" no longer assumes commits and PRs: the text says "simple, repetitive work", and the examples (`create-commit`, …) are the skills actually found in your history. The hand-off note mentions `git status` / `git diff` and edited files only when the session had a git branch or edits.

## [1.0.0] - 2026-12-01

### Added

- **MIT license** (`LICENSE`), shipped in the `.vsix`.
- **Welcome on first run**: a one-time notification with how many sessions WhyLimit found and over how many days, **Open analysis**, and **Keep 90 days of history** when Claude Code keeps conversations for less than 60 days.
- **All projects when the open folder has no sessions**: the panel and the status bar show all projects instead of an empty page, with a note saying why.
- On the first panel load, the daily summaries are built straight away, so *Usage by week* is not empty for the first minute.
- **One-command install**: `npm run install-local` links this folder into VS Code, registers it in `extensions.json` (with a backup) and replaces older links; run it again after a version bump. `npm run uninstall-local` removes it, `--dry-run` shows what would change, and `npm run package` builds a `.vsix`.
- **A page for no history at all**: when there is no Claude Code history on the computer, the panel explains where WhyLimit looks and offers to open the extra data folders setting.
- **Clear quota notes**: without limit figures, the status bar tooltip says to run `/usage` once. When Claude Code is not signed in to a Claude account (usually an API key), the quota section explains there is no 5-hour or weekly limit and the costs are real spend.

### Changed

- **English is the default language.** Vietnamese is one click away (top right of the panel) or in `whylimit.language`; a saved choice is kept.
- Shorter status bar tooltip: four short lines instead of six.
- Shorter wording in the *Usage by week* section and its history warning.

### Fixed

- **Much lower memory on the first load.** Transcripts are read in 1 MB chunks instead of whole files, and the background thread hands unused memory back to the system once idle. With a 711 MB history the peak dropped from about 780 MB to about 300 MB, and memory settles at about 140 MB instead of 400 MB. Results are identical, and the first load is slightly faster.
- The status bar tooltip no longer says a model "auto-compacts at ~224k" as if that were a fixed point. Auto-compaction is mentioned only when it lowered the thresholds, with the range of points seen.

## [0.3.0] - 2026-12-01

### Added

- **Parallel sessions** in the status bar. It shows the session that costs most per turn, with the number of other sessions running (`(+2)`), and the tooltip lists them all. Each session uses its own model's thresholds.
- **Ask Claude to write it**: a second hand-off button that copies a request for Claude to write a fuller hand-off note.
- **Format check**: a warning at the top of the panel when Claude Code's transcripts or `~/.claude.json` no longer contain the fields WhyLimit reads.
- **Integration test** (`npm run test:integration`) inside the installed VS Code, with a temporary profile.
- Packaging instructions for a `.vsix`, and `.vscodeignore`.

### Changed

- **Analysis runs on a background thread** (`engine.js` + `worker.js`), so VS Code no longer freezes while the panel loads.
- The status bar follows `/model` right away instead of after Claude's next reply.
- **"Done" detection is exact where possible:**
  - copy requests ask Claude to keep a `<!-- whylimit:<id> -->` marker at the end of the rule;
  - turned-off MCP servers are read from Claude Code's own per-project list.
- **Before/after** shows how many Claude replies each side is based on, and says *Not enough data* below 30 replies on either side.
- **Enabling the reminder hook** checks that `node` exists (through the login shell) and writes its absolute path into the hook.

### Fixed

- The red "conversation too long" notification no longer holds up status bar updates while it stays open.

## [0.2.0] - 2026-12-01

### Added

- **Real limit figures.** The 5-hour and weekly limit percentages are read from the cache Claude Code keeps in `~/.claude.json`, with their reset times. WhyLimit adds its own estimate of usage since the last fetch. The status bar shows the % when the 5-hour limit reaches 80% or the weekly limit 90%, and the tooltip always shows both.
- **Automatic calibration.** Every new real figure becomes a comparison point. The budget is the median of the last 8 points, and the panel shows how much the points disagree. Typing a % from `/usage` is still possible and now adds a point instead of replacing a single value.
- **Daily summaries** in `~/.claude/whylimit/daily.json`, so weekly trends and before/after survive Claude Code deleting old transcripts. They feed a new **Usage by week** chart in the Progress tab.
- **Keep 90 days of history** button and command: sets `cleanupPeriodDays` to 90 in `~/.claude/settings.json`, with a backup.
- `whylimit.extraDirs` setting: read copies of other machines' `~/.claude/projects` folders.
- The "Long replies" card shows how much of the output is Claude thinking.
- Automated tests (`npm test`) with generated transcripts in a temporary folder.

### Changed

- **Costs use Claude Code's real price table** (API-price-equivalent dollars) instead of fixed relative weights. 1-hour cache writes are priced as such. Fixed prices remain as a fallback when the table is missing. Shares between causes, models and token types shift as a result; cache writes in particular were undercounted before.
- The weekly window uses the real reset time instead of assuming a rolling 7 days.

### Removed

- The `whylimit.weeklyBudget` setting, replaced by comparison points.

## [0.1.0] - 2026-12-01

First release.

### Status bar

- Size of the current conversation (`Chat` / `Long chat` / `Too long`), coloured yellow and red at the conversation-length thresholds, refreshed every 15 seconds.
- Drops to the post-compact size right after `/compact`, using the transcript's compaction record.
- One-time alert when a conversation turns red, with **Copy /compact** and **Copy hand-off**.
- Tooltip with the thresholds in use, where they come from, and today's quota pace once calibrated.

### Panel

- Header:
  - scope switch (project / all projects);
  - period buttons (1 / 7 / 30 days);
  - a plain-language summary line;
  - "updated N min ago" with a refresh button;
  - language switch (Vietnamese / English).
- Background refresh when the panel is visible and its data is older than 5 minutes, keeping the tab and scroll position.
- **Overview**:
  - verdict with estimated saving and up to five ranked suggestions;
  - five health cards with analogies;
  - quota, trend against the previous period, and the costliest sessions;
  - usage chart: by hour for 1 day, by day for 7 days, grouped by week for 30 days. Shares in %, the busiest bar in orange, the in-progress bar faded;
  - technical details.
- **Culprits**:
  - start-up cost breakdown per instruction file, skill and MCP server;
  - costliest shell commands;
  - reminder hook;
  - repeated work;
  - model by type of work.
- **Sessions**:
  - hand-off text to continue in a fresh session;
  - session replay with thresholds, compactions (automatic ones in red) and the biggest jumps with their cause.
- **Progress**: before/after tracking of suggestions, and the weekly report export.
- Version shown at the bottom of the panel, read from `package.json`.
- Readable in light and dark themes.

### Suggestions and tracking

- Every copy button pastes straight into Claude's chat box:
  - `/compact`, `/model` and `/mcp` buttons copy the command;
  - rule buttons copy a request for Claude to add the rule to `~/.claude/CLAUDE.md`.
- **I did this** starts a before/after comparison (7 days before vs. since).
- Suggestions are detected as done automatically when their rule is already in a CLAUDE.md file, or when an MCP server no longer appears at start-up. Removed auto-detections stay removed.
- The *compact* suggestion also appears after repeated automatic compactions, and says how often and at what length they happened.

### Quota

- Current 5-hour block rebuilt from request timestamps (all projects). It shows start, reset time, time left, and usage compared with your heaviest and median blocks of the last 14 days.
- Weekly % of quota and daily pace after calibrating with `/usage`.

### Conversation-length thresholds

- `whylimit.contextWarnK` and `whylimit.contextAlertK` settings. `0` (the default) means automatic.
- Automatic mode lowers the thresholds for a model that auto-compacts early, learned from your history, with no model table to maintain. The defaults of 100k / 150k are never raised.

### Analysis

- Bottom-up cost per token type, model, agent, skill, MCP server, session, day and hour, with relative weights per token type and model.
- Top-down attribution of context growth to start-up, Claude's own messages, tool results and leftovers after compaction.
- Compactions counted from `compact_boundary` records, separating manual from automatic ones.

### Other

- Optional reminder hook (`hooks/bash-guard.js`) that nudges Claude when a shell command prints a lot. It is installed into `~/.claude/settings.json` with a backup and never blocks commands.
- Weekly digest notification and Markdown report export, with session titles hidden by default.
- Vietnamese and English interface.
