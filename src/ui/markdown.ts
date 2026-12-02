// Markdown export of the report (the panel itself is in render.ts).
// ---------------------------------------------------------------- markdown export
import { isLive } from '../quota';
import { actionText, metricText } from '../i18n';
import type { Report, Texts } from '../types';
function markdown({ rep, t, days, scopeLabel, showTitles }: { rep: Report; t: Texts; days: number; scopeLabel: string; showTitles: boolean }) {
  const M = t.md; const L = [];
  const title = (s: { title: string }, i: number) => (showTitles ? s.title || '(untitled)' : M.session(i + 1));
  L.push(M.title(new Date().toLocaleDateString('sv')), '', M.period(days, scopeLabel), '');
  L.push(`## ${M.verdict}`, '', rep.headline.healthy ? t.headlineGood : t.headlineCause[rep.headline.cause]);
  if (!rep.headline.healthy && rep.headline.savingPct >= 5) L.push('', t.saving(rep.headline.savingPct));
  if (rep.trend) L.push('', Math.abs(rep.trend.pct) < 5 ? t.trendFlat(rep.days) : rep.trend.pct > 0 ? t.trendUp(rep.trend.pct, rep.days) : t.trendDown(rep.trend.pct, rep.days));
  if (rep.quota && isLive(rep.quota.week)) L.push('', t.quotaOn(rep.quota.week));
  L.push('', `## ${M.health}`, '');
  for (const m of rep.metrics) { const d = metricText(t, m); L.push(`- **${d.name}** — ${t.level[m.level]}: ${d.desc(m.value, m)}`); }
  L.push('', `## ${M.actions}`, '');
  for (const a of rep.actions) { const d = actionText(t, a); L.push(`- **${d.t}** — ${d.b}`); }
  L.push('', `## ${M.culprits}`, '');
  for (const d of rep.drivers.slice(0, 6)) L.push(`- ${t.driver(d.id)}: ${d.share.toFixed(1)}%`);
  const B = rep.culprits.baseline;
  if (B) { L.push('', `### ${M.baseline} (~${t.k1(B.tokens)})`, ''); for (const g of B.groups) L.push(`- ${(t.group[g.id] || { n: g.id }).n}: ~${t.k1(g.tokens)}`); }
  if (rep.culprits.commands.length) {
    L.push('', `### ${M.commands}`, '', `| ${t.thCommand} | ${t.thShare} | ${t.thCalls} | ${t.thAvgOut} | ${t.thLimited} |`, '|---|---|---|---|---|');
    for (const c of rep.culprits.commands.slice(0, 8)) L.push(`| \`${c.key}\` | ${c.share.toFixed(1)}% | ${c.calls} | ~${t.k1(c.avgTok)} | ${c.limitedPct}% |`);
  }
  L.push('', `## ${M.sessions}`, '');
  rep.topSessions.slice(0, 5).forEach((s, i) => L.push(`- ${title(s, i)} · ${s.date} · ${Math.round(s.share)}% · peak ${s.peakK}k`));
  L.push('', `_${M.disclaimer}_`, '');
  return L.join('\n');
}

export { markdown };
