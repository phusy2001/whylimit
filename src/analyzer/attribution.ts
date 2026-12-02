// Top-down view of one session: who put the context there, and how long was it carried?

import { CHARS_PER_TOKEN } from './util';
import { driverId } from './tools';
import type { AnalysisResult, MainReq, Sink, TranscriptFile } from '../types';
/**
 * Adds the session's compactions, context growth (by driver), commands, reads and repeats to R.
 * `main` = the session's main-thread requests in the window; `sink` = { L8, drv } from requests.ts.
 */
function attributeGrowth({ R, F, main, since, until, sink }: { R: AnalysisResult; F: TranscriptFile; main: MainReq[]; since: number; until: number; sink: Sink }) {
  const { L8, drv } = sink;
  const sid = main[0].sid; const si = R.sessionInfo[sid];
  // Top-down: who put the context there, and how long is it carried?
  // Segment = run of turns between compactions. Compactions come from the transcript's
  // compact_boundary records; a >40% context drop without one (older transcripts, resumes)
  // still starts a new segment but is not counted as a compaction.
  const seg = []; let start = 0; let ci = 0;
  const cps = F.compacts.filter((c) => c.t >= since && c.t <= until);
  for (let i = 1; i <= main.length; i++) {
    let marker = null;
    while (i < main.length && ci < cps.length && cps[ci].t <= main[i].r.t) { if (cps[ci].t > main[i - 1].r.t) marker = cps[ci]; ci++; }
    if (i === main.length || marker || main[i].ctx < main[i - 1].ctx * 0.6) {
      if (marker) {
        R.compactions++; si.compactAt.push({ turn: i, trigger: marker.trigger });
        if (marker.trigger === 'auto') {
          R.autoCompact.n++; R.autoCompact.preSum += marker.pre || main[i - 1].ctx;
          if (R.lite) L8(marker.t).autoCompacts++;
        }
      }
      seg.push([start, i]); start = i;
    }
  }
  const readCount: Record<string, { n: number; tok: number }> = {};
  const cmdCount: Record<string, { n: number; tok: number }> = {};
  for (const [s, e] of seg) {
    for (let i = s; i < e; i++) {
      si.points.push(main[i].ctx);
      const prev = i === s ? 0 : main[i - 1].ctx;
      const delta = main[i].ctx - prev; if (delta <= 0) continue;
      const carryTurns = e - 1 - i;
      const unit = main[i].cwRate + main[i].P.cr * carryTurns; // cost per token added now: written once, re-read every later turn
      if (i === s) {
        const id = s === 0 ? 'baseline' : 'post-compact';
        if (s === 0) {
          R.baseline.sum += delta; R.baseline.n++;
          if (R.lite) { const x = L8(main[i].r.t); x.baseline.sum += delta; x.baseline.n++; }
        }
        drv(id, delta, delta * unit, carryTurns, main[i].r.t);
        if (s > 0) si.jumps.push({ turn: i, delta, label: id });
        continue;
      }
      // Part of the growth is Claude's own previous message (text + tool inputs);
      // the rest is tool results (or, without tools, the user's next message).
      const own = Math.min(delta, main[i - 1].r.usage.output_tokens || 0);
      const rest = delta - own;
      const bump = (id: string, tok: number) => drv(id, tok, tok * unit, carryTurns, main[i].r.t);
      if (own > 0) bump('assistant', own);
      const calls = main[i - 1].r.calls;
      const sizes = calls.map((c) => F.results.get(c.id) || 0);
      const sum = sizes.reduce((a, b) => a + b, 0);
      if (rest <= 0) continue;
      if (!calls.length) { bump('text', rest); continue; }
      let best = { tok: -1, c: calls[0] }; // calls is not empty here
      for (const [k, c] of calls.entries()) {
        const share = sum > 0 ? sizes[k] / sum : 1 / calls.length;
        const tok = rest * share; const cost = tok * unit;
        const id = driverId(c.name);
        drv(id, tok, cost, carryTurns, main[i].r.t);
        if (c.name === 'Bash') {
          const x = (R.commands[c.key] ||= { cost: 0, calls: 0, tokens: 0, limited: 0, example: c.cmd as string });
          x.cost += cost; x.calls++; x.tokens += sizes[k] / CHARS_PER_TOKEN; if (c.limited) x.limited++;
          const ck = c.cmd as string; (cmdCount[ck] ||= { n: 0, tok: 0 }).n++; cmdCount[ck].tok += sizes[k] / CHARS_PER_TOKEN;
        } else if (c.name === 'Read' && c.key) {
          const x = (R.reads[c.key] ||= { cost: 0, calls: 0, tokens: 0 });
          x.cost += cost; x.calls++; x.tokens += sizes[k] / CHARS_PER_TOKEN;
          (readCount[c.key] ||= { n: 0, tok: 0 }).n++; readCount[c.key].tok += sizes[k] / CHARS_PER_TOKEN;
        }
        if (tok > best.tok) best = { tok, c };
      }
      si.jumps.push({ turn: i, delta: rest, label: driverId(best.c.name), detail: best.c.name === 'Bash' ? best.c.cmd : best.c.key });
    }
  }
  for (const [k, v] of Object.entries(readCount)) if (v.n >= 3) R.repeats.push({ sid, kind: 'read', target: k, count: v.n, tokens: (v.tok * (v.n - 1)) / v.n });
  for (const [k, v] of Object.entries(cmdCount)) if (v.n >= 3 && v.tok / v.n > 300) R.repeats.push({ sid, kind: 'bash', target: k, count: v.n, tokens: (v.tok * (v.n - 1)) / v.n });
}

export { attributeGrowth };
