// Splits the first request of a session (the "baseline" every turn re-reads) into its parts.

import { add } from './util';
const MARKERS = [
  ['deferred tools', 'mcpList'], ['MCP Server Instructions', 'mcpInstr'],
  ['Available agent types', 'agents'], ['skills are available', 'skills'],
];
function splitBaseline(shape: { system?: { text?: string; }[]; tools?: { name: string; }[]; }, blobs: string[]): Record<string, number> {
  const parts: Record<string, number> = {};
  for (const b of shape.system || []) add(parts, 'system', (b.text || '').length);
  for (const t of shape.tools || []) add(parts, 'tooldef:' + t.name, JSON.stringify(t).length);
  for (const text of blobs) {
    if (!text) continue;
    // instruction files ("Contents of /path (...):")
    const re = /Contents of (\S+?)(?: \([^)]*\))?:\n/g;
    const hits: [number,string][] = [];
    let m; while ((m = re.exec(text))) hits.push([m.index, m[1]]);
    if (hits.length) {
      add(parts, 'context', hits[0][0]);
      hits.forEach(([i, p], k) => {
        let end = k + 1 < hits.length ? hits[k + 1][0] : text.length;
        const close = text.indexOf('</system-reminder>', i); if (close > 0 && close < end) { add(parts, 'context', end - close); end = close; }
        add(parts, 'file:' + p, end - i);
      });
      continue;
    }
    const found: [number,string][] = MARKERS.map(([mk, id]) => ([text.indexOf(mk), id] as [number, string])).filter(([i]) => i >= 0).sort((a, b) => a[0] - b[0]);
    if (!found.length) { add(parts, 'context', text.length); continue; }
    add(parts, 'env', found[0][0]);
    found.forEach(([i, id], k) => {
      const end = k + 1 < found.length ? found[k + 1][0] : text.length;
      const sec = text.slice(i, end);
      if (id === 'skills') {
        let rest = sec.length;
        for (const line of sec.split('\n- ').slice(1)) {
          const name = line.split(':').slice(0, line.includes(':') && /^[\w-]+:[\w-]+:/.test(line) ? 2 : 1).join(':').trim();
          add(parts, 'skill:' + name, line.length + 3); rest -= line.length + 3;
        }
        add(parts, 'skills', Math.max(0, rest));
      } else if (id === 'mcpInstr') {
        const segs = sec.split('\n## '); add(parts, 'mcpInstr', segs[0].length);
        for (const s of segs.slice(1)) add(parts, 'mcpInstr:' + s.split('\n')[0].trim(), s.length + 4);
      } else if (id === 'mcpList') {
        let rest = sec.length;
        for (const line of sec.split('\n')) {
          const mm = /^mcp__([^_]+(?:_[^_]+)*?)__/.exec(line.trim());
          if (mm) { add(parts, 'mcpList:' + mm[1], line.length + 1); rest -= line.length + 1; }
        }
        add(parts, 'mcpList', Math.max(0, rest));
      } else add(parts, id, sec.length);
    });
  }
  return parts;
}

export { splitBaseline };
