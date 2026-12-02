// Webview HTML (4 tabs). Styles and the browser script are real files in ui/; the Markdown export is ui/markdown.ts.
// Single source of truth for the version shown in the panel footer (same as the Extensions view).
import { version as VERSION } from '../package.json';
import { MIN_REQUESTS, actionKey, actionServer } from './report';
import { isLive, isPaced, shownUnseen } from './quota';
import { actionText, metricText, formatMessages, LANGS } from './i18n';
import { CSS, CLIENT_JS } from './ui/assets';
import { markdown } from './ui/markdown';
import { costParts, quotaHeadline } from './costmode';
import type { Chart, HistoryState, Limits, Quota, Report, SessionInfo, Texts, ViewModel } from './types';
/** HTML-escapes any value. */
const esc = (s: unknown) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[c]);

const hourOf = (b: { hour?: number }) => b.hour ?? 0;

function bars(map: Record<string, number>, T: number, n: number, label: (k: string) => string) {
  const rows = Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, n);
  if (!rows.length) return '<p class="muted">–</p>';
  return rows.map(([k, v]) => {
    const p = (100 * v) / T;
    return `<div class="row"><span class="lbl" title="${esc(label(k))}">${esc(label(k))}</span><span class="bar"><i style="width:${Math.min(p, 100)}%"></i></span><span class="pct">${p.toFixed(1)}%</span></div>`;
  }).join('');
}
function barRow(label: string, value: number, max: number, right: string, title?: string) {
  return `<div class="row"><span class="lbl" title="${esc(title || label)}">${esc(label)}</span><span class="bar"><i style="width:${Math.min(100, (100 * value) / (max || 1))}%"></i></span><span class="pct wide">${esc(right)}</span></div>`;
}

// ---------------------------------------------------------------- tabs
function tabOverview({ R, rep, t, state }: ViewModel) {
  const T = R.total || 1;
  const h = rep.headline;
  const headline = h.healthy ? t.headlineGood : t.headlineCause[h.cause];
  const savingLine = !h.healthy && h.savingPct >= 5 ? `<p class="saving">${esc(t.saving(h.savingPct))}</p>` : '';
  const tracked = new Map(state.applied.map((x) => [x.key, x]));

  const actions = rep.actions.length ? rep.actions.map((a) => {
    const d = actionText(t, a);
    const key = actionKey(a);
    const copyText = 'copy' in a ? a.copy : '';
    const copy = d.btn && copyText ? `<button class="primary" data-copy="${esc(copyText)}">${esc(d.btn)}</button>` : '';
    const track = tracked.get(key);
    const apply = track ? `<span class="muted small2">✓ ${esc(track.auto ? t.trackingAuto : t.tracking)}</span>`
      : `<button data-apply="${esc(JSON.stringify({ id: a.id, server: actionServer(a) || null }))}">${esc(t.btnApplied)}</button>`;
    return `<div class="tip"><b>${esc(d.t)}</b><div>${esc(d.b)}</div><div class="btns">${copy}${apply}</div></div>`;
  }).join('') : `<p class="muted">${t.noActions}</p>`;

  const cards = rep.metrics.map((m) => {
    const d = metricText(t, m);
    return `<div class="card ${m.level}"><div class="cardhead"><b>${esc(d.name)}</b><span class="badge ${m.level}">${esc(t.level[m.level])}</span></div>
      <div>${esc(d.desc(m.value, m))}</div>${m.level !== 'ok' ? `<div class="analogy">${esc(d.analogy)}</div>` : ''}<div class="tech">${esc(typeof d.tech === 'function' ? d.tech(rep.ctxK) : d.tech)}</div></div>`;
  }).join('');

  let trend = `<p class="muted">${t.trendNone}</p>`;
  if (rep.trend) {
    const p = rep.trend.pct;
    const line = Math.abs(p) < 5 ? t.trendFlat(rep.days) : p > 0 ? t.trendUp(p, rep.days) : t.trendDown(p, rep.days);
    trend = `<p>${esc(line)}</p>${rep.spike ? `<p class="spike">${esc(t.spikeLine(rep.spike.ratio))}</p>` : ''}${rep.trend.topSession ? `<p class="muted">${esc(t.trendTop(rep.trend.topSession))}</p>` : ''}`;
  }

  const movers = rep.movers.length ? `<h3>${t.secMovers}</h3>${rep.movers.map((m) => `<div class="srow">${esc(t.moverRow(m))}</div>`).join('')}` : '';
  const quota = quotaSection(rep, t);

  const daily = chart(rep.chart, T, t);
  const sessions = rep.topSessions.slice(0, 3).map((s) => `<div class="srow">${esc(t.sessionRow(s))}</div>`).join('');
  const drv = rep.drivers.slice(0, 9).map((d) => `<tr><td>${esc(t.driver(d.id))}</td><td>${d.share.toFixed(1)}%</td><td>${d.avgK}k</td><td>${d.events}</td><td>${d.carried}</td></tr>`).join('');

  // Signed in with a real quota: that % is what limits you, so it comes first.
  const qh = quotaHeadline(rep, t);
  const hot = isLive(rep.quota?.five) && rep.quota.five.livePct >= 80 || isLive(rep.quota?.week) && rep.quota.week.livePct >= 85;
  const qHead = qh ? `<div class="headline ${hot ? 'bad' : 'ok'}"><div class="big">${esc(qh)}</div></div>` : '';

  return `
${qHead}<div class="headline ${h.healthy ? 'ok' : 'bad'}"><div class="big">${esc(headline)}</div>${savingLine}</div>
<h2>${t.secActions}</h2>${actions}
<h2>${t.secHealth}</h2><div class="cards">${cards}</div>
<h2>${t.secQuota}</h2>${quota}
<h2>${t.secTrend}</h2>${trend}${movers}
<h2>${t.secSessions}</h2>${sessions}
<h2>${rep.chart.mode === 'hour' ? t.secHourly : t.secDaily}</h2>${daily}
<details class="adv"><summary>${t.advanced}</summary>
<p class="muted">${t.advIntro}</p>
<h3>${t.step1}</h3>${bars(R.tokenType, T, 4, (k) => t.tokenType[k] || k)}
<h3>${t.step2}</h3>${bars(R.cacheReadByCtx, T, 4, (k) => t.ctxBucket(k, rep.ctxK))}
<h3>${t.step3}</h3><p class="muted">${esc(t.step3note(rep))}</p>
<table><tr><th>${t.thSource}</th><th>${t.thShare}</th><th>${t.thSize}</th><th>${t.thEvents}</th><th>${t.thCarried}</th></tr>${drv}</table>
<h3>${t.overview}</h3>
<details><summary>${t.byModel}</summary>${bars(R.model, T, 6, (k) => k)}</details>
<details><summary>${t.byAgent}</summary>${bars(R.agent, T, 2, (k) => t.agent[k] || k)}</details>
<details><summary>${t.bySkill}</summary>${bars(R.skill, T, 8, (k) => k)}</details>
<details><summary>${t.byMcp}</summary>${bars(R.mcp, T, 8, (k) => k)}</details>
<details><summary>${t.bySession}</summary>${bars(R.session, T, 8, (k) => (R.sessionInfo[k] && R.sessionInfo[k].title) || k.slice(0, 8))}</details>
</details>`;
}

function tabCulprits({ rep, t, state }: ViewModel) {
  const C = rep.culprits;
  // 2. baseline
  let base = `<p class="muted">${t.baselineNone}</p>`;
  const B = C.baseline;
  if (B) {
    const max = B.groups[0] ? B.groups[0].tokens : 1;
    base = `<p>${esc(t.baselineIntro(B))}</p>` + B.groups.map((g) => {
      const G = t.group[g.id] || { n: g.id, h: '' };
      const items = g.items.filter((x) => x.name).map((x) => barRow(g.id === 'files' ? t.short(x.name) : x.name, x.tokens, max, `~${t.k1(x.tokens)}`, x.name)).join('');
      return `<details ${g === B.groups[0] ? 'open' : ''}><summary>${barRowInline(G.n, g.tokens, max, `~${t.k1(g.tokens)}`)}</summary><p class="muted">${esc(G.h)}</p>${items}</details>`;
    }).join('');
  }
  // 1. commands
  const cmax = C.commands[0] ? C.commands[0].share : 1;
  const cmds = C.commands.length
    ? `<table><tr><th>${t.thCommand}</th><th>${t.thShare}</th><th>${t.thCalls}</th><th>${t.thAvgOut}</th><th>${t.thLimited}</th></tr>${C.commands.map((c) =>
      `<tr><td title="${esc(c.example)}"><code>${esc(c.key)}</code></td><td><span class="mini"><i style="width:${(100 * c.share) / cmax}%"></i></span> ${c.share.toFixed(1)}%</td><td>${c.calls}</td><td>~${t.k1(c.avgTok)}</td><td class="${c.limitedPct < 50 ? 'warnText' : ''}">${c.limitedPct}%</td></tr>`).join('')}</table><p class="muted small2">${t.limitedHint}</p>`
    : `<p class="muted">${t.commandsNone}</p>`;
  // 5. guard
  const g = state.guard;
  const guard = `<p class="muted">${esc(t.guardIntro)}</p><p><b>${esc(g.installed ? t.guardOn(g.count) : t.guardOff)}</b></p>` +
    (g.installed ? `<button id="guardOff">${t.btnUninstallGuard}</button>` : `<button id="guardOn" class="primary">${t.btnInstallGuard}</button>`);
  // 4. repeats
  const reps = C.repeats.length ? C.repeats.map((x) => `<div class="srow">${esc(t.repeatRow(x))}</div>`).join('') : `<p class="muted">${t.repeatsNone}</p>`;
  // 9. routine
  const r = C.routine;
  const routine = r.share > 0
    ? `<p>${esc(t.routineLine(r))}</p>${[...r.bySkill.map((s) => ([s.skill, s.share] as [string, number])), ...(r.simple > 0 ? [([t.routineShort, r.simple] as [string, number])] : [])].map(([k, v], _, all) => barRow(k, v, Math.max(...all.map((x) => x[1])), `${v.toFixed(1)}%`)).join('')}`
    : `<p class="muted">${t.routineNone}</p>`;

  return `
<h2>${t.secBaseline}</h2>${base}
<h2>${t.secCommands}</h2><p class="muted">${t.commandsIntro}</p>${cmds}
<h2>${t.secGuard}</h2>${guard}
<h2>${t.secRepeats}</h2><p class="muted">${t.repeatsIntro}</p>${reps}
<h2>${t.secRoutine}</h2>${routine}<p class="muted small2">${t.routineHint}</p>`;
}
const barRowInline = (label: string, value: number, max: number, right: string) =>
  `<span class="inl"><span class="lbl">${esc(label)}</span><span class="bar"><i style="width:${Math.min(100, (100 * value) / (max || 1))}%"></i></span><span class="pct wide">${esc(right)}</span></span>`;

function timelineSvg(si: SessionInfo, t: Texts, lim: Limits) {
  const pts = si.points; const n = pts.length;
  if (n < 2) return '';
  const Wd = 640, H = 190, L = 40, B = 22, TOP = 10;
  const yMax = Math.max(lim.alert * 1.07, ...pts) * 1.05;
  const x = (i: number) => L + (i * (Wd - L - 8)) / (n - 1);
  const y = (v: number) => H - B - (v / yMax) * (H - B - TOP);
  const step = Math.max(1, Math.floor(n / 400));
  const line = [];
  for (let i = 0; i < n; i += step) line.push(`${x(i).toFixed(1)},${y(pts[i]).toFixed(1)}`);
  line.push(`${x(n - 1).toFixed(1)},${y(pts[n - 1]).toFixed(1)}`);
  const guide = (v: number, cls: string) => `<line x1="${L}" x2="${Wd - 8}" y1="${y(v)}" y2="${y(v)}" class="${cls}"/><text x="${L - 4}" y="${y(v) + 4}" text-anchor="end" class="ax">${v / 1000}k</text>`;
  const comp = si.compactAt.map((c) => `<line x1="${x(c.turn)}" x2="${x(c.turn)}" y1="${TOP}" y2="${H - B}" class="cmp ${c.trigger}"/>`).join('');
  const marks = si.jumps.map((j, k) => `<circle cx="${x(j.turn)}" cy="${y(pts[j.turn] || 0)}" r="8" class="mk"/><text x="${x(j.turn)}" y="${y(pts[j.turn] || 0) + 4}" text-anchor="middle" class="mkt">${k + 1}</text>`).join('');
  return `<svg viewBox="0 0 ${Wd} ${H}" class="tl" role="img">${guide(lim.warn, 'g100')}${guide(lim.alert, 'g150')}<line x1="${L}" x2="${Wd - 8}" y1="${H - B}" y2="${H - B}" class="axis"/>${comp}<polyline points="${line.join(' ')}" class="ln"/>${marks}<text x="${L}" y="${H - 6}" class="ax">1</text><text x="${Wd - 8}" y="${H - 6}" text-anchor="end" class="ax">${n}</text></svg>`;
}

function tabSessions({ R, rep, t, state }: ViewModel) {
  const list = rep.topSessions;
  const sel = list.find((s) => s.id === state.session) ? state.session : list[0] && list[0].id;
  const si = sel && R.sessionInfo[sel];
  const picker = `<p>${t.pickSession} <select id="sess">${list.map((s) => `<option value="${esc(s.id)}" ${s.id === sel ? 'selected' : ''}>${esc(t.sessionRow(s))}</option>`).join('')}</select></p>`;
  const lim = (si && si.lim) || R.ctx;
  const timeline = si ? `${timelineSvg(si, t, lim)}<p class="muted small2">${t.timelineNote({ warn: Math.round(lim.warn / 1000), alert: Math.round(lim.alert / 1000) })} ${esc(t.compacts(si.compactAt.filter((c) => c.trigger === 'manual').length, si.compactAt.filter((c) => c.trigger === 'auto').length))}</p>` +
    si.jumps.map((j, k) => `<div class="srow"><span class="num">${k + 1}</span> ${esc(t.jumpRow(j, t.driver(j.label)))}</div>`).join('') : '';
  const f = state.handoff;
  const handoff = f && f.ctx
    ? `<p>${esc(t.handoffIntro(f))}</p><div class="btns"><button class="primary" data-copy="${esc(t.handoffText(f))}">${t.btnHandoff}</button>`
      + `<button data-copy="${esc(t.handoffAiPrompt)}">${t.btnHandoffAi}</button></div>`
      + `<p class="muted small2">${esc(t.handoffChoice)}</p><details><summary class="muted">…</summary><pre>${esc(t.handoffText(f))}</pre></details>`
    : `<p class="muted">${t.handoffNone}</p>`;
  return `<h2>${t.secHandoff}</h2>${handoff}<h2>${t.secTimeline}</h2>${picker}${timeline}`;
}

function tabProgress({ t, state }: ViewModel) {
  const rows = state.applied.length ? state.applied.map((x) => {
    const name = t.actionName[x.a.id] + (x.a.server ? ` (${x.a.server})` : '');
    const body = x.pending ? `<span class="muted">${t.appliedPending}</span>`
      : x.ba ? `<span class="badge ${x.ba.verdict === 'better' ? 'ok' : x.ba.verdict === 'worse' ? 'bad' : 'warn'}">${esc(t.verdict[x.ba.verdict])}</span> ${esc(t.appliedValue(x.ba))}${x.ba.verdict === 'insufficient' ? `<br><span class="muted small2">${esc(t.insufficientNote(MIN_REQUESTS))}</span>` : ''}` : '–';
    return `<div class="srow"><b>${esc(name)}</b> · <span class="muted">${esc(t.appliedSince(new Date(x.at).toLocaleDateString('sv')))}${x.auto ? ' · ' + esc(t.autoTag) : ''}</span><br>${body} <button class="link" data-untrack="${esc(x.key)}">${t.btnUntrack}</button></div>`;
  }).join('') : `<p class="muted">${t.appliedNone}</p>`;
  return `<h2>${t.secApplied}</h2><p class="muted">${t.appliedIntro}</p>${rows}
${longTerm(state.history, t)}
<h2>${t.secWeekly}</h2><p class="muted">${t.weeklyIntro}</p><button id="export" class="primary">${t.btnExport}</button>`;
}

/** Weekly totals from WhyLimit's own daily summaries, plus Claude Code's transcript retention. */
function longTerm(H: HistoryState | null | undefined, t: Texts) {
  if (!H) return '';
  let out = `<h2>${t.secLongTerm}</h2><p class="muted">${t.longTermIntro}</p>`;
  const W = H.weeks || [];
  if (W.length < 2) out += `<p class="muted">${t.longTermNone}</p>`;
  else {
    const max = Math.max(...W.map((w) => w.total), 1);
    const many = W.length > 8;
    const cols = W.map((w, i) => {
      const d = new Date(w.at);
      const v = H.weekBudget ? `${Math.round((100 * w.total) / H.weekBudget)}%` : `${Math.round((100 * w.total) / max)}%`;
      const partial = w.days < 7;
      const showV = !many || w.total === max || i === W.length - 1;
      const title = `${t.weekOf(t.dm(d))}: ${H.weekBudget ? t.weekPctLimit(v) : t.weekPctMax(v)}${partial ? ` (${t.weekDays(w.days)})` : ''}`;
      return `<div class="col" title="${esc(title)}"><div class="plot"><span class="pv">${showV ? v : ''}</span>`
        + `<i class="${w.total === max ? 'peak' : ''} ${partial ? 'part' : ''}" style="height:${w.total ? Math.max(2, Math.round((90 * w.total) / max)) : 1}px"></i></div>`
        + `<span class="xl">${!many || i % 4 === 0 || i === W.length - 1 ? esc(t.dm(d)) : ''}</span></div>`;
    }).join('');
    out += `<div class="daily">${cols}</div><p class="muted small2">${H.weekBudget ? t.longTermNoteLimit : t.longTermNoteMax}</p>`;
  }
  const r = H.retention;
  if (r && r.days < 60) out += `<p class="warnText">${esc(t.retentionShort(r.days))}</p><button id="keepHistory" class="primary">${t.btnKeep}</button>`;
  else if (r) out += `<p class="muted small2">${esc(t.retentionOk(r.days))}</p>`;
  return out;
}

/**
 * Quota: real % from Claude Code when available (plus WhyLimit's estimate of usage since),
 * otherwise the user's own 5-hour blocks and a manual /usage calibration.
 */
function quotaSection(rep: Report, t: Texts) {
  const Q: Partial<Quota> = rep.quota || {};
  const f = rep.five;
  const bar = (p: number, hotAt: number) => `<div class="bar big"><i class="${p >= hotAt ? 'hot' : ''}" style="width:${Math.min(Math.max(p, 0), 100)}%"></i></div>`;
  let out = `<h3>${t.five.title}</h3>`;
  if (isLive(Q.five)) {
    out += `<p>${esc(t.fiveOn(Q.five))}</p>${bar(Q.five.livePct, 80)}`;
    const u5 = shownUnseen(Q.five);
    if (u5) out += `<p class="muted small2">${esc(t.quotaUnseen(u5, false))}</p>`;
    if (f && f.enough && f.current) out += `<p class="muted small2">${esc(t.five.used(f.current))}</p>`;
  } else if (f) { // no real figure: compare with the user's own past blocks
    const c = f.current;
    if (!c) out += `<p class="muted">${t.five.none}</p>`;
    else {
      out += `<p>${esc(t.five.time(c))}</p>`;
      const cur = f.enough ? f.current : null;
      if (cur) {
        const hot = cur.ofPeak >= 80 || cur.vsTypical >= 2;
        out += `${bar(cur.ofPeak, 80)}<p class="${hot ? 'warnText' : ''}">${esc(t.five.used(cur))}${hot ? ' ' + esc(t.five.warn) : ''}</p>`;
      } else out += `<p class="muted">${t.five.notEnough}</p>`;
    }
    out += `<p class="muted small2">${t.five.note}</p>`;
  }
  out += `<h3>${t.five.weekTitle}</h3>`;
  const w = Q.week;
  if (isLive(w)) {
    out += `<p>${esc(t.quotaOn(w))}</p>${bar(w.livePct, 85)}`;
    if (isPaced(w)) out += `<p class="${w.todayPct > w.safePct ? 'warnText' : ''}">${esc(t.pace(w))}</p>`;
    const uw = shownUnseen(w);
    if (uw) out += `<p class="muted small2">${esc(t.quotaUnseen(uw, true))}</p>`;
    const b = w.n ? w : Q.five;
    if (b && b.n != null && b.n >= 3 && b.spread != null) out += `<p class="muted small2">${esc(t.quotaSpread({ n: b.n, spread: b.spread }))}</p>`;
    else if (b && b.n) out += `<p class="muted small2">${esc(t.quotaFew(b.n))}</p>`;
  } else out += `<p class="muted">${esc(rep.signedIn === false ? t.quotaApiKey : t.quotaOff)}</p>`;
  const staleDays = Q.lastCalibration ? Math.floor((Date.now() - Q.lastCalibration) / 864e5) : 0;
  if (Q.source === 'manual' && staleDays >= 5) out += `<p class="warnText">${esc(t.quotaStale(staleDays))}</p>`;
  if (Q.source === 'auto') out += `<p class="muted small2">${esc(t.quotaSource)}</p>`;
  out += `<button id="cal" class="${w ? '' : 'primary'}">${w ? t.btnRecalibrate : t.btnCalibrate}</button>`;
  return out;
}

/** Usage bar chart: % of the period on each bar, busiest bar in orange, the in-progress bucket faded. */
function chart({ mode, bars }: Chart, T: number, t: Texts) {
  const max = Math.max(...bars.map((b) => b.value), 1);
  const peak = bars.findIndex((b) => b.value === max);
  const many = bars.length > 14; // too narrow to label every bar
  const cols = bars.map((b, i) => {
    const pct = (100 * b.value) / T;
    const d = new Date(b.at);
    const pctTxt = pct >= 0.5 ? `${pct.toFixed(0)}%` : b.value ? '<1%' : '';
    const showPct = !many || i === peak || b.partial;
        let top, bottom;
    if (mode === 'hour') {
      top = b.partial ? t.nowHour : hourOf(b) % 3 === 0 ? t.hh(hourOf(b)) : '';
      bottom = '';
    } else if (many) { // long range: group by week, label each Monday + today
      const mon = d.getDay() === 1 && !bars[i + 1]?.partial; // a Monday right before "Today" would collide
      top = b.partial ? t.today : mon ? t.wd[1] : '';
      bottom = mon || b.partial ? t.dm(d) : '';
    } else {
      top = b.partial ? t.today : t.wd[d.getDay()];
      bottom = t.dm(d);
    }
    const title = `${mode === 'hour' ? `${t.dm(d)} ${t.hh(hourOf(b))}` : `${t.wd[d.getDay()]} ${t.dm(d)}`}: ${pctTxt || '0%'}`;
    const cls = [i === peak && b.value ? 'peak' : '', b.partial ? 'part' : ''].join(' ').trim();
    const wk = mode === 'day' && many && i > 0 && d.getDay() === 1 ? ' wk' : '';
    return `<div class="col${wk}" title="${esc(title)}"><div class="plot"><span class="pv">${showPct ? pctTxt : ''}</span>`
      + `<i class="${cls}" style="height:${b.value ? Math.max(2, Math.round((90 * b.value) / max)) : 1}px"></i></div>`
      + `<span class="xl">${esc(top)}</span><span class="xl">${esc(bottom)}</span></div>`;
  }).join('');
  return `<div class="daily ${mode}">${cols}</div><p class="muted small2">${t.chartNote}</p>`;
}

// ---------------------------------------------------------------- page
function html(ctx: ViewModel&{ scope: string }) {
  const { rep, t, scope, days, projectName, fellBack } = ctx;
  const proj = projectName || '—';
  // Keep a non-standard saved value (e.g. 14) visible instead of silently showing nothing selected.
  const dayOpts = [...new Set([1, 7, 30, days])].sort((a, b) => a - b);
  const top = `<div class="top"><h1>${t.title}</h1><div class="meta">
  <span id="upd" class="muted small2" data-at="${Date.now()}" data-s="${esc(JSON.stringify({ now: t.updated.now, min: t.updated.min('#'), hour: t.updated.hour('#') }))}"></span>
  <button id="r" class="icon" title="${esc(t.btnRefresh)}" aria-label="${esc(t.btnRefresh)}">↻</button>
  <select id="l" aria-label="Language">${Object.entries(LANGS).map(([code, x]) => `<option value="${code}"${code === t.lang ? ' selected' : ''}>${esc(x.langName)}</option>`).join('')}</select></div></div>`;
  const controls = `<div class="controls">
  <span class="seg"><span class="muted">${t.scope}</span>
    <button class="${scope === 'workspace' ? 'on' : ''} proj" data-scope="workspace" title="${esc(t.scopeProjectTip(proj))}" ${projectName && !fellBack ? '' : 'disabled'}>${esc(t.scopeProject(proj))}</button><button class="${scope === 'all' ? 'on' : ''}" data-scope="all">${t.scopeAll}</button></span>
  <span class="seg"><span class="muted">${t.periodPre}</span>${dayOpts.map((x) => `<button class="${x === days ? 'on' : ''}" data-days="${x}">${x}</button>`).join('')}<span class="muted post">${t.periodPost}</span></span></div>${fellBack ? `<p class="muted small2">${esc(t.fellBack(proj))}</p>` : ''}`;
  if (rep.empty && !rep.hasHistory) { // nothing from Claude Code on this computer (or in the extra folders) at all
    return page(t, `${top}<div class="headline"><div><b>${esc(t.noHistory.title)}</b></div><div>${esc(t.noHistory.body)}</div></div><button id="openSettings">${esc(t.noHistory.btn)}</button>`);
  }
  if (rep.empty) return page(t, `${top}${controls}<p>${t.empty}</p>`);
  const tabs: ('overview'|'culprits'|'sessions'|'progress')[] = ['overview', 'culprits', 'sessions', 'progress'];
  const where = scope === 'workspace' && projectName ? projectName : t.scopeAll;
  // Claude Code changed a format WhyLimit reads: say so instead of showing silently wrong numbers.
  const fmt = formatMessages(rep, t).map((m) => `<div class="headline"><div>${esc(m)}</div></div>`).join('');
  const cp = costParts(rep, t);
  const costNote = `<p class="muted small2 costnote" title="${esc(cp.tip)}"><b>${esc(cp.label)}</b> · ${esc(cp.tip)}${cp.match ? ' ' + esc(cp.match) : ''}</p>`;
  const body = `${top}${controls}<p class="muted summary">${esc(t.sub(rep, days, where))}</p>${costNote}${fmt}
<nav class="tabs">${tabs.map((k) => `<button data-tab="${k}">${t.tabs[k]}</button>`).join('')}</nav>
<section data-panel="overview">${tabOverview(ctx)}</section>
<section data-panel="culprits">${tabCulprits(ctx)}</section>
<section data-panel="sessions">${tabSessions(ctx)}</section>
<section data-panel="progress">${tabProgress(ctx)}</section>
<p class="muted small">${t.note}</p><p class="muted small2">WhyLimit ${VERSION}</p>`;
  return page(t, body);
}

function page(t: Texts, body: string) {
  return `<!doctype html><html lang="${t.lang}"><head><meta charset="utf-8"><style>
${CSS}</style></head><body>${body}
<script>${CLIENT_JS}</script></body></html>`;
}

export { html, page, markdown };
