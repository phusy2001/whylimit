# Translation glossary

One table of the recurring terms in WhyLimit's UI, so every language picks the same word each time. English (`src/i18n/en.ts`) is the source; `vi.ts` was written by a native speaker, while `ja.ts`, `zh.ts` and `es.ts` are machine-translated and **not yet reviewed by native speakers**.

`test/glossary.test.ts` reads the two tables below, so keep their format: a header row, a separator row, then one row per term, with one column per language code in `LANGS` (`src/i18n/index.ts`). Use `-` in a cell when a term has no fixed wording in that language.

## Keep in English (every language)

These must appear exactly as written wherever `en.ts` uses them. The test checks it. Backticks are only for readability and are stripped by the parser.

| Keep in English | Why |
| --- | --- |
| `WhyLimit` | Product name |
| `Claude Code` | Product name |
| `Anthropic` | Company name |
| `CLAUDE.md` | File name |
| `/usage` | Command in Claude Code |
| `/compact` | Command in Claude Code |
| `/clear` | Command in Claude Code |
| `/mcp` | Command in Claude Code |
| `/model` | Command in Claude Code |
| `/plugin` | Command in Claude Code |
| `MCP` | Protocol name |
| `Markdown` | Format name |
| `VS Code` | Product name |
| `token` | Kept in English in all five languages (plural `tokens` in es, no plural in vi/ja/zh) |
| `cache read` | Technical note in parentheses, matches Claude's own billing terms |
| `cache write` | Technical note in parentheses |
| `PostToolUse` | Hook event name |
| `cleanupPeriodDays` | Setting key |
| `whylimit.routineSkills` | Setting key |
| `whylimit.exportSessionTitles` | Setting key |
| `Bash` | Tool name |

Code identifiers, file paths (`~/.claude/projects`, `~/.claude/settings.json`, `.claude/agents`), setting keys and shell syntax (`| head`, `git status / git diff`) are never translated or re-spaced.

## Translated terms

| Term | en | vi | ja | zh-CN | es |
| --- | --- | --- | --- | --- | --- |
| usage | usage | mức dùng | 使用量 | 用量 | uso |
| quota (section) | Quota | Hạn mức | 利用上限 | 额度 | Cuota |
| limit (5-hour / weekly) | limit | hạn mức | 上限 | 上限 | límite |
| 5-hour block | 5-hour block | phiên 5 giờ | 5時間ブロック | 5 小时区块 | bloque de 5 horas |
| weekly | weekly | tuần / theo tuần | 週間 | 每周 | semanal |
| reset | reset | làm mới | リセット | 重置 | reiniciar |
| session | session | phiên | セッション | 会话 | sesión |
| conversation | conversation | cuộc trò chuyện / hội thoại | 会話 | 对话 | conversación |
| turn | turn | lượt | ターン | 轮 | turno |
| context | context | ngữ cảnh | コンテキスト | 上下文 | contexto |
| compact (verb) | compact | nén | compact | 压缩 | compactar |
| auto-compact | compact automatically | tự nén | 自動で compact | 自动压缩 | compactar automáticamente |
| hand-off | hand-off | bàn giao | 引き継ぎ | 交接 | traspaso |
| start-up cost | start-up cost | chi phí khởi động | 開始コスト | 启动开销 | coste de arranque |
| model | model | mô hình | モデル | 模型 | modelo |
| lighter model | lighter model | mô hình nhẹ hơn | 軽量モデル | 更轻量的模型 | modelo más ligero |
| subagent / helper | helper agent | trợ lý phụ | ヘルパーエージェント | 辅助 agent | agente auxiliar / ayudante |
| MCP server | MCP server | kết nối / server MCP | MCP サーバー | MCP 服务器 | servidor MCP |
| connection (MCP) | connection | kết nối | 接続 | 连接 | conexión |
| skill | skill | skill | スキル | skill | skill (feminine: una skill) |
| transcript | transcript | transcript (lịch sử trò chuyện) | トランスクリプト | transcript | transcripción |
| history | history | lịch sử | 履歴 | 历史记录 | historial |
| reply | reply | câu trả lời / lần trả lời | 返信 | 回复 | respuesta |
| culprits (tab) | Culprits | Thủ phạm | 原因 | 元凶 | Culpables |
| overview (tab) | Overview | Tổng quan | 概要 | 概览 | Resumen |
| progress (tab) | Progress | Tiến độ | 進捗 | 进展 | Progreso |
| Settings | Settings | Settings (not translated) | 設定 | 设置 | Ajustes |
| status bar | status bar | thanh trạng thái | ステータスバー | 状态栏 | barra de estado |
| estimate | estimate | ước tính | 推定 / 推定値 | 估算 | estimación |
| real figure | real figure | số thật | 実測値 | 真实数据 | cifra real |
| hook | hook | hook | フック | hook | hook |
| project | project | dự án | プロジェクト | 项目 | proyecto |
| untitled | untitled | chưa đặt tên | 無題 | 无标题 | sin título |
| peak | peak | đỉnh | ピーク | 峰值 | pico |
| computer / machine | computer, machine | máy | コンピューター, マシン | 电脑, 本机 | equipo, ordenador (metaphor only) |

## Style rules per language

General: translate for a non-technical user first; keep the English technical term as a small note (`cache read`, `baseline`, `subagents`) in the `tech` strings, as English does. Mirror English where it varies on purpose (for example "computer" in most strings, "machine" in two).

- **vi**: informal "bạn", no honorific. Decimal comma for ratios (`2,5 lần`). Space before `%` is not used (`12%`). Words borrowed as-is: file, skill, hook, token, server, Settings.
- **ja**: polite です/ます form. Full-width punctuation `、。：（）「」` in sentences; keep ASCII inside code, paths and `k`/`%` figures. Space between Latin/number runs and Japanese text (`約 5k token`, `使用量の 12% が`) as the existing file does. Katakana long vowel marks as in the VS Code Japanese UI (コンピューター, サーバー, フォルダー).
- **zh-CN**: Simplified Chinese, "你" (informal, not "您"). Full-width punctuation `，。：；（）` and curly quotes `“ ”`; ASCII punctuation inside code and figures. Space between Chinese and Latin/number runs (`约 5k token`). Arabic numerals, `5 小时`, not `五小时`.
- **es**: neutral Spain Spanish ("coste", "ordenador", "equipo"), informal "tú" imperatives (`Ejecuta`, `Pulsa`). Number formats follow `es-ES` locale in code; percentages are written `12%` with no space; `×` and `~` as in English. Uses opening/closing marks `¿ ?` and ASCII double quotes for UI names.
- **All**: percentages are `12%` (no space before `%`); `k` for thousands of tokens (`~5k`); command names (`/compact`) are never translated, translate only the words around them. Never translate the tab names inside a sentence differently from the tab's own label (`Culprits` tab, `Sessions` tab).

## Changes made in the consistency pass

- zh: `五小时区块` changed to `5 小时区块` in `five.notEnough` (all other strings use `5 小时区块`).
- vi: `model này` changed to `mô hình này` in `status.tipLimits` (everywhere else "model" is `mô hình`).
- es: `cinco horas` changed to `5 horas` in `five.notEnough` (other strings use `bloque de 5 horas`).
- es: `se ha autocompactado` changed to `se ha compactado automáticamente` in `status.tipLimits` (matching `Claude tuvo que compactar automáticamente` and `automáticamente` elsewhere).

## To review by native speakers

Not changed, because the better choice is not clear without a native reader.

- **vi, "hội thoại" vs "cuộc trò chuyện"**: both mean "conversation" and are used about equally. Pick one.
- **vi, "phiên" for both session and 5-hour block**: `phiên 5 giờ` can be confused with a Claude Code session. Consider `khung 5 giờ` for the block.
- **vi, "hạn mức" for both quota and limit**: English separates "Quota" (section title) from "limit". Check that this does not read as the same thing.
- **vi, "Settings" not translated**: the other three translate it. Confirm this matches the VS Code Vietnamese UI.
- **ja, `compact` left in English** (`早めに compact`): consider `圧縮` or `コンパクト化`. `/compact` itself stays.
- **ja, "ヘルパー" vs "ヘルパーエージェント"** and **"チャット" vs "会話"** (status bar uses チャット): decide on one form each.
- **ja, "利用上限" (section title) vs "上限"** and **"マシン"/"コンピューター"**: English mixes "machine" and "computer" too; check it reads naturally.
- **ja, `token` vs `トークン`**: kept as `token`, like all languages. Confirm.
- **ja, "API キー" vs es/vi/zh "API key"**: only ja translates.
- **zh, "额度" (section/pace) vs "上限" (limit)**: check the split. Also "辅助 agent" vs a fully Chinese "子代理", and "元凶" for "Culprits" (strong tone).
- **zh, `transcript`, `skill`, `hook`, `agent` left in English**: confirm for a general audience.
- **zh, "本机" vs "这台电脑"** (mirrors English "machine"/"computer").
- **es, "ayudantes" vs "agentes auxiliares"**: both used for helper agents (English says "helper agents" and "helpers"). Check that "ayudantes" alone is clear.
- **es, "Cuota" (title) vs "límite"**, **"Chat" in the status bar vs "conversación"**, and **"skill" kept in English** (consider `habilidad`).
- **es, "Resumen" is both the Overview tab and the word for "summary"**: check for confusion in `appliedIntro`.
