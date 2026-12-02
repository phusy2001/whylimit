# Contributing to WhyLimit

Thanks for helping. WhyLimit is a small VS Code extension with no runtime dependencies, and it should stay that way.

## Setup

Requires Node.js 20+ and VS Code 1.85+.

```bash
npm ci
npm run check     # lint + typecheck + unit tests (CI runs this)
npm run build
npm run install-local   # link the build into VS Code to try it
```

`npm run test:integration` starts a real VS Code with a temporary profile (macOS by default; set `VSCODE_PATH` elsewhere).

## Code layout

| Path | Purpose |
|---|---|
| `src/extension.ts` | Entry point: creates the classes in `src/ext/` and wires them together |
| `src/ext/` | The VS Code side, one class per concern: `EngineClient` (worker thread), `Store` (globalState), `Insights`, `Panel`, `StatusBar`, `Commands`, `Notices`; `config.ts` reads the settings |
| `src/engine.ts`, `src/worker.ts` | Everything that reads data, without VS Code, and the background thread that runs it (with a direct fallback) |
| `src/analyzer/` | Transcript analysis, one concern per file (`parse`, `pricing`, `limits`, `requests`, `attribution`, `baseline`, `classify`, `tools`, `roots`, `session`, `analyze`); `index.ts` is the public API |
| `src/report.ts` | Turns analysis into a language-neutral report: cards, verdict, suggestions, culprits, trend, chart, 5-hour blocks, before/after |
| `src/quota.ts`, `src/history.ts`, `src/settings.ts`, `src/claude-state.ts` | Quota estimates; daily summaries; Claude Code's `settings.json` (no VS Code import); `~/.claude.json` reader |
| `src/i18n/` | All text: `texts.ts` is the interface every language file (`en`, `vi`, `ja`, `zh`, `es`) must satisfy, so the compiler catches drift; `index.ts` lists the languages |
| `src/render.ts`, `src/ui/` | The panel HTML; `ui/` has the stylesheet, the webview script `client.js` (the only plain JavaScript) and the Markdown export |
| `src/hooks/bash-guard.ts` | The reminder hook |
| `src/paths.ts`, `constants.ts`, `types.ts` | Every `~/.claude` path, shared constants, shared data shapes |
| `scripts/` | `build.ts` (esbuild into `dist/`, what the `.vsix` ships), `install-local.ts`, `demo-data.ts` (made-up history), `screenshots.ts` |
| `test/` | Unit tests with a fake-transcript builder; `test/integration/` runs WhyLimit inside a real VS Code |
| `tsconfig.json`, `eslint.config.ts`, `.github/workflows/ci.yml` | Strict TypeScript, lint rules (no `!` outside tests), CI |

## Scripts and tests

```bash
npm run check             # lint + typecheck + unit tests
npm run coverage          # unit tests with a coverage report
npm run test:integration  # real VS Code (macOS); set VSCODE_PATH elsewhere
npm run demo              # made-up Claude Code history, opens VS Code on it
npm run screenshots       # regenerates docs/screenshots from the demo data (needs Chrome)
```

`npm run package` runs `check` first, and CI runs `check` and the build on Linux, macOS and Windows for every push and pull request. Unit tests use a temporary fake home folder, so they never read or change your real `~/.claude`. They cover pricing, compactions, thresholds, quota, 5-hour blocks, history, before/after, "done" detection and the format check, and render the whole panel and the Markdown export in every language (failing on any `undefined` or `NaN` in the text). The integration test starts a separate VS Code with a temporary profile and checks that the extension activates, its commands exist, the panel renders on the background thread, the first run defaults to English with welcome data, and the status bar gets a text. Your profile and `~/.claude` are not touched.

## Ground rules

- **No network calls and no runtime dependencies.** The privacy promise in the README depends on it.
- **Read-only by default.** Anything that writes outside the extension's own storage must ask first, back up what it changes, and be listed in the README table "What WhyLimit writes, and privacy".
- Tests use a temporary fake home folder. Never read or change a real `~/.claude` from a test.
- User-facing text goes through `src/i18n/` and needs both English and Vietnamese. See "Adding or fixing a language" below.
- Keep TypeScript strict, with no non-null assertions in new code. See `src/` layout in the README.

## Adding or fixing a language

All text lives in TypeScript, not JSON, because many strings are functions that take numbers, names and money and handle plurals, word order and weekday names. The `Texts` interface in `src/i18n/texts.ts` makes the compiler list every missing or mistyped entry.

**Add a language**

1. Copy `src/i18n/en.ts` to `src/i18n/<code>.ts` and translate it, using the wording in [`docs/i18n-glossary.md`](docs/i18n-glossary.md) and its style rules. Keep the technical term as a small note, as the other files do.
2. In `src/i18n/index.ts`, import it and add it to `LANGS`. The key is the value of the `whylimit.language` setting (for example `de` or `pt-BR`).
3. In `package.json`, add the key to the `whylimit.language` `enum` and a matching line to `enumDescriptions`.
4. Run `npm run check`. The i18n and render tests loop over `LANGS`, so the new language is checked automatically, including for any `undefined` or `NaN` in the output.
5. Add a column for the new language to both tables in `docs/i18n-glossary.md` (`test/glossary.test.ts` fails until you do) and add its style rules.
6. Add a line to `CHANGELOG.md` and mention in the pull request whether a native speaker wrote or reviewed it.

**Fix a translation**: edit the string in that language's file and open a pull request. Check [`docs/i18n-glossary.md`](docs/i18n-glossary.md) first: it lists the chosen word for each recurring term (session, limit, compact, model...), the terms that stay in English (`Claude Code`, `/usage`, `/compact`...) and the style rules per language. Only `vi.ts` was written by a native speaker; `ja.ts`, `zh.ts` and `es.ts` are machine-translated, so wording fixes from native speakers are very welcome.

**Propose a wording change** that affects a term used in many places (for example "limit" or "session"): open an issue or pull request that changes the glossary row and updates every matching string in that language's file in the same change. Questions that need a native reader go in the glossary's "To review by native speakers" section. `test/glossary.test.ts` checks that the glossary has a column for every language and that keep-in-English terms are not translated.

## Pull requests

1. Open an issue first for anything bigger than a small fix.
2. Add or update tests, and add a line to `CHANGELOG.md`.
3. Make sure `npm run check` passes.
4. Never include real transcripts, paths or account details in issues, tests or fixtures. Use made-up data like `test/fixtures.ts`.

By contributing, you agree that your work is released under the MIT License.

## Releasing (maintainers)

1. Update `version` in `package.json` and add a `## [x.y.z] - date` section to `CHANGELOG.md`.
2. Commit, then `git tag vx.y.z && git push origin main vx.y.z`.
3. The Release workflow checks that the tag matches `package.json`, runs `npm run package`, attaches the `.vsix` to a GitHub Release (with the changelog section as notes) and publishes to the Visual Studio Marketplace and Open VSX when the `VSCE_PAT` and `OVSX_PAT` repository secrets exist.
4. `publisher` in `package.json` is `phusy2001`; the `VSCE_PAT` token must belong to that Marketplace publisher.
