// Names a tool call so the UI can group it: driver ids, shell command keys, per-tool details.

/** Stable driver ids; the UI layer translates them. */
function driverId(name: string | undefined) {
  if (!name) return 'text';
  if (name.startsWith('mcp__')) return 'mcp:' + name.split('__')[1];
  if (name === 'Agent' || name === 'Task') return 'agent';
  return 'tool:' + name;
}

/** "cd x && npx ng test --watch=false | tail" -> "npx ng test" */
function cmdKey(cmd: unknown) {
  const raw = String(cmd || '').replace(/["'`]/g, '');
  for (let seg of raw.split(/\s*(?:\n|\|\||&&|\||;)\s*/)) {
    seg = seg.trim();
    if (!seg || seg.startsWith('#') || /^cd(\s|$)/.test(seg) || /^(then|do|done|fi|else|esac|EOF|\}|\{)$/.test(seg)) continue;
    const sub = /^[A-Za-z_][A-Za-z0-9_]*=\$\((.*)/.exec(seg); // x=$(cmd ...)
    if (sub) seg = sub[1];
    if (/^(for|while|until|select)\s/.test(seg)) continue;
    seg = seg.replace(/^(if|do|then|else|time|sudo|nohup|command|exec|env)\s+/, '').replace(/^timeout\s+\S+\s+/, '');
    const w = seg.split(/\s+/).filter((x) => x && !/^[A-Za-z_][A-Za-z0-9_]*=/.test(x) && !x.startsWith('<<') && !x.startsWith('$('));
    if (!w.length) continue;
    w[0] = w[0].replace(/^.*\//, '').replace(/^\$\(/, '');
    if (!w[0] || /^[^a-zA-Z]/.test(w[0])) continue;
    const n = { npx: 3, npm: 3, pnpm: 3, yarn: 3, git: 2, gh: 3, adb: 2, xcrun: 3, docker: 2, node: 2, ionic: 3, ng: 2, aws: 3, bash: 2, sh: 2, pod: 2 }[w[0]] || 1;
    const parts = [w[0]];
    for (let i = 1; i < w.length && parts.length < n; i++) {
      if (/^[-<>$]/.test(w[i])) continue;
      parts.push(w[i].replace(/^.*\//, '').slice(0, 40));
    }
    return parts.join(' ');
  }
  return '(other)';
}
const isLimited = (cmd: string) => /\|\s*(head|tail|grep|rg|wc|jq|cut|awk|sed\s+-n|sort\s*\|\s*head)/.test(cmd) || /\s(--quiet|-q|--silent|-s)\b/.test(cmd);

function toolDetail(name: string, input: Record<string, any>| null | undefined): { key: string; cmd?: string; limited?: boolean; } {
  input = input || {};
  if (name === 'Bash') return { key: cmdKey(input.command), cmd: String(input.command || '').slice(0, 300), limited: isLimited(String(input.command || '')) };
  if (name === 'Read' || name === 'Edit' || name === 'Write' || name === 'NotebookEdit') return { key: input.file_path || input.notebook_path || '' };
  if (name === 'Grep' || name === 'Glob') return { key: String(input.pattern || '').slice(0, 80) };
  return { key: '' };
}

export { driverId, cmdKey, isLimited, toolDetail };
