# Troubleshooting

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
