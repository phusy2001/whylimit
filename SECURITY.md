# Security policy

WhyLimit reads Claude Code transcripts on your machine and makes no network requests. It can edit `~/.claude/settings.json` (with a backup) only when you ask.

## Reporting a vulnerability

Please do not open a public issue. Use GitHub's private reporting: **Security → Report a vulnerability** on this repository. Include what you found, how to reproduce it, and the version.

You can expect a first reply within about 7 days. Only the latest release is supported.

Reports of interest include anything that could leak transcript content, write outside the paths listed in the README, or run unexpected commands (for example through the optional Bash hook).
