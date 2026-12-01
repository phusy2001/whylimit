#!/usr/bin/env node
'use strict';
// WhyLimit guard — Claude Code PostToolUse hook for Bash.
// When a command prints a lot, it adds a short note for Claude (additionalContext)
// suggesting to limit output next time. It never blocks or modifies the command.
// Limit: WHYLIMIT_BASH_LIMIT (characters, default 20000 ≈ 6k tokens).
const fs = require('fs');
const os = require('os');
const path = require('path');

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { raw += c; });
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}');
    if (input.tool_name !== 'Bash') return;
    const r = input.tool_response;
    const text = typeof r === 'string' ? r : r ? `${r.stdout || ''}${r.stderr || ''}` : '';
    const limit = Number(process.env.WHYLIMIT_BASH_LIMIT) || 20000;
    if (text.length <= limit) return;
    const k = Math.round(text.length / 3.5 / 1000);
    const cmd = String((input.tool_input && input.tool_input.command) || '').slice(0, 200);
    try {
      const dir = path.join(os.homedir(), '.claude', 'whylimit');
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(path.join(dir, 'guard.log'), JSON.stringify({ t: Date.now(), session: input.session_id, chars: text.length, cmd }) + '\n');
    } catch { /* logging is best-effort */ }
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PostToolUse',
        additionalContext: `WhyLimit: the last command printed ~${k}k tokens, which now stays in context for the rest of this session. ` +
          'For similar commands, limit the output (e.g. `| tail -50`, `| head -50`, `grep`, a quiet/summary flag) unless the full output is really needed.',
      },
    }));
  } catch { /* never break the tool call */ }
});
