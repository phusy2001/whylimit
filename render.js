'use strict';
// Webview HTML (4 tabs) + Markdown export.
// Single source of truth for the version shown in the panel footer (same as the Extensions view).
const VERSION = require('./package.json').version;
const { MIN_REQUESTS } = require('./report');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function bars(map, T, n, label) {
  const rows = Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, n);
  if (!rows.length) return '<p class="muted">–</p>';
  return rows.map(([k, v]) => {
    const p = (100 * v) / T;
    return `<div class="row"><span class="lbl" title="${esc(label(k))}">${esc(label(k))}</span><span class="bar"><i style="width:${Math.min(p, 100)}%"></i></span><span class="pct">${p.toFixed(1)}%</span></div>`;
  }).join('');
}
function barRow(label, value, max, right, title) {
  return `<div class="row"><span class="lbl" title="${esc(title || label)}">${esc(label)}</span><span class="bar"><i style="width:${Math.min(100, (100 * value) / (max || 1))}%"></i></span><span class="pct wide">${esc(right)}</span></div>`;
}

// ---------------------------------------------------------------- tabs
function tabOverview({ R, rep, t, state }) {
  const T = R.total || 1;
  const h = rep.headline;
  const headline = h.healthy ? t.headlineGood : t.headlineCause[h.cause];
  const savingLine = !h.healthy && h.savingPct >= 5 ? `<p class="saving">${esc(t.saving(h.savingPct))}</p>` : '';
  const tracked = new Map(state.applied.map((x) => [x.key, x]));

  const actions = rep.actions.length ? rep.actions.map((a) => {
    const d = t.action[a.id](a);
    const key = a.id + (a.server ? ':' + a.server : '');
    const copy = d.btn && a.copy ? `<button class="primary" data-copy="${esc(a.copy)}">${esc(d.btn)}</button>` : '';
    const apply = tracked.has(key) ? `<span class="muted small2">✓ ${esc(tracked.get(key).auto ? t.trackingAuto : t.tracking)}</span>`
      : `<button data-apply="${esc(JSON.stringify({ id: a.id, server: a.server || null }))}">${esc(t.btnApplied)}</button>`;
    return `<div class="tip"><b>${esc(d.t)}</b><div>${esc(d.b)}</div><div class="btns">${copy}${apply}</div></div>`;
  }).join('') : `<p class="muted">${t.noActions}</p>`;

  const cards = rep.metrics.map((m) => {
    const d = t.metric[m.id];
    return `<div class="card ${m.level}"><div class="cardhead"><b>${esc(d.name)}</b><span class="badge ${m.level}">${esc(t.level[m.level])}</span></div>
      <div>${esc(d.desc(m.value, m))}</div>${m.level !== 'ok' ? `<div class="analogy">${esc(d.analogy)}</div>` : ''}<div class="tech">${esc(typeof d.tech === 'function' ? d.tech(rep.ctxK) : d.tech)}</div></div>`;
  }).join('');

  let trend = `<p class="muted">${t.trendNone}</p>`;
  if (rep.trend) {
    const p = rep.trend.pct;
    const line = Math.abs(p) < 5 ? t.trendFlat(rep.days) : p > 0 ? t.trendUp(p, rep.days) : t.trendDown(p, rep.days);
    trend = `<p>${esc(line)}</p>${rep.trend.topSession ? `<p class="muted">${esc(t.trendTop(rep.trend.topSession))}</p>` : ''}`;
  }

  const quota = quotaSection(rep, t);

  const daily = chart(rep.chart, T, t);
  const sessions = rep.topSessions.slice(0, 3).map((s) => `<div class="srow">${esc(t.sessionRow(s))}</div>`).join('');
  const drv = rep.drivers.slice(0, 9).map((d) => `<tr><td>${esc(t.driver(d.id))}</td><td>${d.share.toFixed(1)}%</td><td>${d.avgK}k</td><td>${d.events}</td><td>${d.carried}</td></tr>`).join('');

  return `
<div class="headline ${h.healthy ? 'ok' : 'bad'}"><div class="big">${esc(headline)}</div>${savingLine}</div>
<h2>${t.secActions}</h2>${actions}
<h2>${t.secHealth}</h2><div class="cards">${cards}</div>
<h2>${t.secQuota}</h2>${quota}
<h2>${t.secTrend}</h2>${trend}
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

function tabCulprits({ rep, t, state }) {
  const C = rep.culprits;
  // 2. baseline
  let base = `<p class="muted">${t.baselineNone}</p>`;
  if (C.baseline) {
    const max = C.baseline.groups[0] ? C.baseline.groups[0].tokens : 1;
    base = `<p>${esc(t.baselineIntro(C.baseline))}</p>` + C.baseline.groups.map((g) => {
      const G = t.group[g.id] || { n: g.id, h: '' };
      const items = g.items.filter((x) => x.name).map((x) => barRow(g.id === 'files' ? t.short(x.name) : x.name, x.tokens, max, `~${t.k1(x.tokens)}`, x.name)).join('');
      return `<details ${g === C.baseline.groups[0] ? 'open' : ''}><summary>${barRowInline(G.n, g.tokens, max, `~${t.k1(g.tokens)}`)}</summary><p class="muted">${esc(G.h)}</p>${items}</details>`;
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
    ? `<p>${esc(t.routineLine(r))}</p>${[...r.bySkill.map((s) => [s.skill, s.share]), ...(r.simple > 0 ? [[t.routineShort, r.simple]] : [])].map(([k, v], _, all) => barRow(k, v, Math.max(...all.map((x) => x[1])), `${v.toFixed(1)}%`)).join('')}`
    : `<p class="muted">${t.routineNone}</p>`;

  return `
<h2>${t.secBaseline}</h2>${base}
<h2>${t.secCommands}</h2><p class="muted">${t.commandsIntro}</p>${cmds}
<h2>${t.secGuard}</h2>${guard}
<h2>${t.secRepeats}</h2><p class="muted">${t.repeatsIntro}</p>${reps}
<h2>${t.secRoutine}</h2>${routine}<p class="muted small2">${t.routineHint}</p>`;
}
const barRowInline = (label, value, max, right) =>
  `<span class="inl"><span class="lbl">${esc(label)}</span><span class="bar"><i style="width:${Math.min(100, (100 * value) / (max || 1))}%"></i></span><span class="pct wide">${esc(right)}</span></span>`;

function timelineSvg(si, t, lim) {
  const pts = si.points; const n = pts.length;
  if (n < 2) return '';
  const Wd = 640, H = 190, L = 40, B = 22, TOP = 10;
  const yMax = Math.max(lim.alert * 1.07, ...pts) * 1.05;
  const x = (i) => L + (i * (Wd - L - 8)) / (n - 1);
  const y = (v) => H - B - (v / yMax) * (H - B - TOP);
  const step = Math.max(1, Math.floor(n / 400));
  const line = [];
  for (let i = 0; i < n; i += step) line.push(`${x(i).toFixed(1)},${y(pts[i]).toFixed(1)}`);
  line.push(`${x(n - 1).toFixed(1)},${y(pts[n - 1]).toFixed(1)}`);
  const guide = (v, cls) => `<line x1="${L}" x2="${Wd - 8}" y1="${y(v)}" y2="${y(v)}" class="${cls}"/><text x="${L - 4}" y="${y(v) + 4}" text-anchor="end" class="ax">${v / 1000}k</text>`;
  const comp = si.compactAt.map((c) => `<line x1="${x(c.turn)}" x2="${x(c.turn)}" y1="${TOP}" y2="${H - B}" class="cmp ${c.trigger}"/>`).join('');
  const marks = si.jumps.map((j, k) => `<circle cx="${x(j.turn)}" cy="${y(pts[j.turn] || 0)}" r="8" class="mk"/><text x="${x(j.turn)}" y="${y(pts[j.turn] || 0) + 4}" text-anchor="middle" class="mkt">${k + 1}</text>`).join('');
  return `<svg viewBox="0 0 ${Wd} ${H}" class="tl" role="img">${guide(lim.warn, 'g100')}${guide(lim.alert, 'g150')}<line x1="${L}" x2="${Wd - 8}" y1="${H - B}" y2="${H - B}" class="axis"/>${comp}<polyline points="${line.join(' ')}" class="ln"/>${marks}<text x="${L}" y="${H - 6}" class="ax">1</text><text x="${Wd - 8}" y="${H - 6}" text-anchor="end" class="ax">${n}</text></svg>`;
}

function tabSessions({ R, rep, t, state }) {
  const list = rep.topSessions;
  const sel = list.find((s) => s.id === state.session) ? state.session : list[0] && list[0].id;
  const si = sel && R.sessionInfo[sel];
  const picker = `<p>${t.pickSession} <select id="sess">${list.map((s) => `<option value="${esc(s.id)}" ${s.id === sel ? 'selected' : ''}>${esc(t.sessionRow(s))}</option>`).join('')}</select></p>`;
  const timeline = si ? `${timelineSvg(si, t, si.lim || R.ctx)}<p class="muted small2">${t.timelineNote({ warn: Math.round((si.lim || R.ctx).warn / 1000), alert: Math.round((si.lim || R.ctx).alert / 1000) })} ${esc(t.compacts(si.compactAt.filter((c) => c.trigger === 'manual').length, si.compactAt.filter((c) => c.trigger === 'auto').length))}</p>` +
    si.jumps.map((j, k) => `<div class="srow"><span class="num">${k + 1}</span> ${esc(t.jumpRow(j, t.driver(j.label)))}</div>`).join('') : '';
  const f = state.handoff;
  const handoff = f && f.ctx
    ? `<p>${esc(t.handoffIntro(f))}</p><div class="btns"><button class="primary" data-copy="${esc(t.handoffText(f))}">${t.btnHandoff}</button>`
      + `<button data-copy="${esc(t.handoffAiPrompt)}">${t.btnHandoffAi}</button></div>`
      + `<p class="muted small2">${esc(t.handoffChoice)}</p><details><summary class="muted">…</summary><pre>${esc(t.handoffText(f))}</pre></details>`
    : `<p class="muted">${t.handoffNone}</p>`;
  return `<h2>${t.secHandoff}</h2>${handoff}<h2>${t.secTimeline}</h2>${picker}${timeline}`;
}

function tabProgress({ t, state }) {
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
function longTerm(H, t) {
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
function quotaSection(rep, t) {
  const Q = rep.quota || {};
  const f = rep.five;
  const bar = (p, hotAt) => `<div class="bar big"><i class="${p >= hotAt ? 'hot' : ''}" style="width:${Math.min(Math.max(p, 0), 100)}%"></i></div>`;
  let out = `<h3>${t.five.title}</h3>`;
  if (Q.five && Q.five.livePct != null) {
    out += `<p>${esc(t.fiveOn(Q.five))}</p>${bar(Q.five.livePct, 80)}`;
    if (f && f.enough && f.current) out += `<p class="muted small2">${esc(t.five.used(f.current))}</p>`;
  } else if (f) { // no real figure: compare with the user's own past blocks
    const c = f.current;
    if (!c) out += `<p class="muted">${t.five.none}</p>`;
    else {
      out += `<p>${esc(t.five.time(c))}</p>`;
      if (f.enough) {
        const hot = c.ofPeak >= 80 || c.vsTypical >= 2;
        out += `${bar(c.ofPeak, 80)}<p class="${hot ? 'warnText' : ''}">${esc(t.five.used(c))}${hot ? ' ' + esc(t.five.warn) : ''}</p>`;
      } else out += `<p class="muted">${t.five.notEnough}</p>`;
    }
    out += `<p class="muted small2">${t.five.note}</p>`;
  }
  out += `<h3>${t.five.weekTitle}</h3>`;
  const w = Q.week;
  if (w && w.livePct != null) {
    out += `<p>${esc(t.quotaOn(w))}</p>${bar(w.livePct, 85)}`;
    if (w.todayPct != null) out += `<p class="${w.todayPct > w.safePct ? 'warnText' : ''}">${esc(t.pace(w))}</p>`;
    const b = w.n ? w : Q.five;
    if (b && b.n >= 3 && b.spread != null) out += `<p class="muted small2">${esc(t.quotaSpread(b))}</p>`;
    else if (b && b.n) out += `<p class="muted small2">${esc(t.quotaFew(b.n))}</p>`;
  } else out += `<p class="muted">${esc(rep.signedIn === false ? t.quotaApiKey : t.quotaOff)}</p>`;
  const staleDays = Q.lastCalibration ? Math.floor((Date.now() - Q.lastCalibration) / 864e5) : 0;
  if (Q.source === 'manual' && staleDays >= 5) out += `<p class="warnText">${esc(t.quotaStale(staleDays))}</p>`;
  if (Q.source === 'auto') out += `<p class="muted small2">${esc(t.quotaSource)}</p>`;
  out += `<button id="cal" class="${w ? '' : 'primary'}">${w ? t.btnRecalibrate : t.btnCalibrate}</button>`;
  return out;
}

/** Usage bar chart: % of the period on each bar, busiest bar in orange, the in-progress bucket faded. */
function chart({ mode, bars }, T, t) {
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
      top = b.partial ? t.nowHour : b.hour % 3 === 0 ? t.hh(b.hour) : '';
      bottom = '';
    } else if (many) { // long range: group by week, label each Monday + today
      const mon = d.getDay() === 1 && !bars[i + 1]?.partial; // a Monday right before "Today" would collide
      top = b.partial ? t.today : mon ? t.wd[1] : '';
      bottom = mon || b.partial ? t.dm(d) : '';
    } else {
      top = b.partial ? t.today : t.wd[d.getDay()];
      bottom = t.dm(d);
    }
    const title = `${mode === 'hour' ? `${t.dm(d)} ${t.hh(b.hour)}` : `${t.wd[d.getDay()]} ${t.dm(d)}`}: ${pctTxt || '0%'}`;
    const cls = [i === peak && b.value ? 'peak' : '', b.partial ? 'part' : ''].join(' ').trim();
    const wk = mode === 'day' && many && i > 0 && d.getDay() === 1 ? ' wk' : '';
    return `<div class="col${wk}" title="${esc(title)}"><div class="plot"><span class="pv">${showPct ? pctTxt : ''}</span>`
      + `<i class="${cls}" style="height:${b.value ? Math.max(2, Math.round((90 * b.value) / max)) : 1}px"></i></div>`
      + `<span class="xl">${esc(top)}</span><span class="xl">${esc(bottom)}</span></div>`;
  }).join('');
  return `<div class="daily ${mode}">${cols}</div><p class="muted small2">${t.chartNote}</p>`;
}

// ---------------------------------------------------------------- page
function html(ctx) {
  const { rep, t, scope, days, projectName, fellBack } = ctx;
  const proj = projectName || '—';
  // Keep a non-standard saved value (e.g. 14) visible instead of silently showing nothing selected.
  const dayOpts = [...new Set([1, 7, 30, days])].sort((a, b) => a - b);
  const top = `<div class="top"><h1>${t.title}</h1><div class="meta">
  <span id="upd" class="muted small2" data-at="${Date.now()}" data-s="${esc(JSON.stringify({ now: t.updated.now, min: t.updated.min('#'), hour: t.updated.hour('#') }))}"></span>
  <button id="r" class="icon" title="${esc(t.btnRefresh)}" aria-label="${esc(t.btnRefresh)}">↻</button>
  <button id="l" class="link">${t.langBtn}</button></div></div>`;
  const controls = `<div class="controls">
  <span class="seg"><span class="muted">${t.scope}</span>
    <button class="${scope === 'workspace' ? 'on' : ''} proj" data-scope="workspace" title="${esc(t.scopeProjectTip(proj))}" ${projectName && !fellBack ? '' : 'disabled'}>${esc(t.scopeProject(proj))}</button><button class="${scope === 'all' ? 'on' : ''}" data-scope="all">${t.scopeAll}</button></span>
  <span class="seg"><span class="muted">${t.periodPre}</span>${dayOpts.map((x) => `<button class="${x === days ? 'on' : ''}" data-days="${x}">${x}</button>`).join('')}<span class="muted post">${t.periodPost}</span></span></div>${fellBack ? `<p class="muted small2">${esc(t.fellBack(proj))}</p>` : ''}`;
  if (rep.empty && !rep.hasHistory) { // nothing from Claude Code on this computer (or in the extra folders) at all
    return page(t, `${top}<div class="headline"><div><b>${esc(t.noHistory.title)}</b></div><div>${esc(t.noHistory.body)}</div></div><button id="openSettings">${esc(t.noHistory.btn)}</button>`);
  }
  if (rep.empty) return page(t, `${top}${controls}<p>${t.empty}</p>`);
  const tabs = ['overview', 'culprits', 'sessions', 'progress'];
  const where = scope === 'workspace' && projectName ? projectName : t.scopeAll;
  // Claude Code changed a format WhyLimit reads: say so instead of showing silently wrong numbers.
  const fmt = (rep.formatIssues || []).map((k) => `<div class="headline"><div>${esc(t.formatIssue[k])}</div></div>`).join('');
  const body = `${top}${controls}<p class="muted summary">${esc(t.sub(rep, days, where))}</p>${fmt}
<nav class="tabs">${tabs.map((k) => `<button data-tab="${k}">${t.tabs[k]}</button>`).join('')}</nav>
<section data-panel="overview">${tabOverview(ctx)}</section>
<section data-panel="culprits">${tabCulprits(ctx)}</section>
<section data-panel="sessions">${tabSessions(ctx)}</section>
<section data-panel="progress">${tabProgress(ctx)}</section>
<p class="muted small">${t.note}</p><p class="muted small2">WhyLimit ${VERSION}</p>`;
  return page(t, body);
}

function page(t, body) {
  return `<!doctype html><html lang="${t.lang}"><head><meta charset="utf-8"><style>
body{font-family:var(--vscode-font-family);color:var(--vscode-foreground);padding:16px 22px;max-width:920px;line-height:1.45}
h1{font-size:1.5em;margin:0 0 2px}h2{font-size:1.1em;margin:24px 0 8px;border-bottom:1px solid var(--vscode-panel-border);padding-bottom:4px}
h3{font-size:.95em;margin:16px 0 4px;color:var(--vscode-descriptionForeground)}
.muted{color:var(--vscode-descriptionForeground)}.small{font-size:.85em;margin-top:28px}.small2{font-size:.85em}
.warnText{color:var(--vscode-charts-orange)}
.top{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}.top h1{margin:0}
.meta{display:flex;align-items:center;gap:6px}
button.icon{background:transparent;color:var(--vscode-foreground);padding:2px 6px;font-size:1.1em;line-height:1;border-radius:3px}
button.icon:hover{background:var(--vscode-toolbar-hoverBackground)}
.controls{display:flex;flex-wrap:wrap;gap:10px 24px;align-items:center;margin:10px 0 6px}
.seg{display:inline-flex;align-items:center;gap:0}.seg .muted{margin-right:6px}.seg .muted.post{margin:0 0 0 6px}
.seg button{border-radius:0;border:1px solid var(--vscode-panel-border);background:transparent;color:var(--vscode-foreground);padding:3px 10px;line-height:1.3}
.seg button+button{border-left:0}
.seg button:first-of-type{border-radius:3px 0 0 3px}.seg button:last-of-type{border-radius:0 3px 3px 0}
.seg button:not(.on):not(:disabled):hover{background:var(--vscode-toolbar-hoverBackground)}
.seg button.on{background:color-mix(in srgb,var(--vscode-button-background) 25%,transparent);border-color:var(--vscode-button-background);font-weight:600}
.seg button+button.on{position:relative;z-index:1;box-shadow:-1px 0 0 var(--vscode-button-background)}
.seg button.proj{max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.summary{margin:4px 0 0}
.tabs{display:flex;gap:2px;border-bottom:1px solid var(--vscode-panel-border);margin:14px 0 4px;flex-wrap:wrap}
.tabs button{background:transparent;color:var(--vscode-descriptionForeground);border:0;border-bottom:2px solid transparent;border-radius:0;padding:6px 12px;font-size:1em}
.tabs button.on{color:var(--vscode-foreground);border-bottom-color:var(--vscode-focusBorder);font-weight:600}
section{display:none}section.on{display:block}
.headline{border-left:5px solid var(--vscode-charts-red);background:var(--vscode-textBlockQuote-background);padding:10px 14px;margin:12px 0}
.headline.ok{border-color:var(--vscode-charts-green)}.headline .big{font-size:1.2em;font-weight:600}.saving{margin:6px 0 0}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px}
.card{border:1px solid var(--vscode-panel-border);border-top:3px solid var(--vscode-charts-green);border-radius:4px;padding:8px 12px}
.card.warn{border-top-color:var(--vscode-charts-yellow)}.card.bad{border-top-color:var(--vscode-charts-red)}
.cardhead{display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:4px}
.badge{--c:var(--vscode-charts-green);font-size:.8em;padding:1px 8px;border-radius:10px;white-space:nowrap;color:var(--vscode-foreground);background:color-mix(in srgb,var(--c) 22%,transparent);border:1px solid var(--c);font-weight:600}
.badge.warn{--c:var(--vscode-charts-yellow)}.badge.bad{--c:var(--vscode-charts-red)}
.analogy{margin-top:6px;font-style:italic;color:var(--vscode-descriptionForeground)}.tech{margin-top:6px;font-size:.78em;color:var(--vscode-descriptionForeground);opacity:.8}
.tip{background:var(--vscode-textBlockQuote-background);border-left:3px solid var(--vscode-charts-orange);padding:8px 12px;margin:8px 0}
.btns{display:flex;gap:8px;align-items:center;margin-top:6px;flex-wrap:wrap}
.row,.inl{display:flex;align-items:center;gap:8px;margin:3px 0}.inl{display:inline-flex;width:calc(100% - 20px)}
.lbl{width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bar{flex:1;background:color-mix(in srgb,var(--vscode-foreground) 12%,transparent);height:10px;border-radius:3px;overflow:hidden;display:block}.bar.big{height:14px;margin:6px 0 10px}
.bar i,.mini i{display:block;height:100%;background:var(--vscode-charts-blue)}.bar i.hot{background:var(--vscode-charts-red)}
.mini{display:inline-block;width:60px;height:8px;background:color-mix(in srgb,var(--vscode-foreground) 12%,transparent);border-radius:2px;overflow:hidden;vertical-align:middle}
.pct{width:52px;text-align:right}.pct.wide{width:70px}
.daily{display:flex;gap:4px;padding-top:6px;margin-bottom:2px}.daily.hour{gap:2px}.col.wk{margin-left:10px}
.col{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;font-size:.72em;color:var(--vscode-descriptionForeground)}
.plot{height:110px;width:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;border-bottom:1px solid var(--vscode-panel-border)}
.pv{white-space:nowrap;margin-bottom:2px;color:var(--vscode-foreground)}
.col i{display:block;width:100%;max-width:40px;background:var(--vscode-charts-blue);border-radius:2px 2px 0 0}
.col i.peak{background:var(--vscode-charts-orange)}.col i.part{opacity:.45}
.xl{white-space:nowrap;line-height:1.3;min-height:1.3em}
.srow{padding:5px 0;border-bottom:1px solid var(--vscode-panel-border)}
.num{display:inline-block;min-width:18px;height:18px;line-height:18px;text-align:center;border-radius:9px;background:var(--vscode-charts-orange);color:#000;font-size:.8em;margin-right:4px}
table{border-collapse:collapse;width:100%}td,th{padding:4px 8px;text-align:left;border-bottom:1px solid var(--vscode-panel-border)}th{color:var(--vscode-descriptionForeground);font-weight:normal}
code{font-family:var(--vscode-editor-font-family)}pre{white-space:pre-wrap;background:var(--vscode-textCodeBlock-background);padding:8px;font-size:.85em}
select,button{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);border:0;padding:4px 10px;border-radius:2px;cursor:pointer;font-family:inherit}
button.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}
button.link{background:transparent;color:var(--vscode-textLink-foreground);padding:0 4px}
button:disabled{opacity:.5;cursor:default}
details{margin:6px 0}summary{cursor:pointer}.adv{margin-top:26px;border-top:1px solid var(--vscode-panel-border);padding-top:10px}.adv>summary{font-weight:600}
svg.tl{width:100%;height:auto;margin:6px 0}.ln{fill:none;stroke:var(--vscode-charts-blue);stroke-width:1.6}
.g100{stroke:var(--vscode-charts-yellow);stroke-dasharray:4 3}.g150{stroke:var(--vscode-charts-red);stroke-dasharray:4 3}
.axis{stroke:var(--vscode-panel-border)}.cmp{stroke:var(--vscode-descriptionForeground);stroke-dasharray:2 3;opacity:.6}.cmp.auto{stroke:var(--vscode-charts-red);opacity:.8}
.ax{fill:var(--vscode-descriptionForeground);font-size:10px}.mk{fill:var(--vscode-charts-orange)}.mkt{fill:#000;font-size:10px;font-weight:600}
</style></head><body>${body}
<script>const v=acquireVsCodeApi();const $=(i)=>document.getElementById(i);const post=(m)=>v.postMessage(m);
const st=v.getState()||{};const save=(p)=>v.setState({...(v.getState()||{}),...p});
function show(tab){document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('on',b.dataset.tab===tab));document.querySelectorAll('[data-panel]').forEach(p=>p.classList.toggle('on',p.dataset.panel===tab));save({tab});}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{show(b.dataset.tab);save({y:0});});
if(document.querySelector('[data-tab]')){show(st.tab||'overview');if(st.y)window.scrollTo(0,st.y);}
let sy;window.addEventListener('scroll',()=>{clearTimeout(sy);sy=setTimeout(()=>save({y:window.scrollY}),150);});
document.querySelectorAll('[data-scope]').forEach(b=>b.onclick=()=>{if(!b.classList.contains('on'))post({c:'scope',v:b.dataset.scope})});
document.querySelectorAll('[data-days]').forEach(b=>b.onclick=()=>{if(!b.classList.contains('on'))post({c:'days',v:+b.dataset.days})});
const upd=$('upd');if(upd){const s=JSON.parse(upd.dataset.s),at=+upd.dataset.at;const tick=()=>{const m=Math.floor((Date.now()-at)/60000);upd.textContent=m<1?s.now:m<60?s.min.replace('#',m):s.hour.replace('#',Math.floor(m/60));};tick();setInterval(tick,30000);}
if($('r'))$('r').onclick=()=>post({c:'refresh'});
if($('l'))$('l').onclick=()=>post({c:'lang'});
if($('cal'))$('cal').onclick=()=>post({c:'calibrate'});
if($('export'))$('export').onclick=()=>post({c:'export'});
if($('keepHistory'))$('keepHistory').onclick=()=>post({c:'keepHistory'});
if($('openSettings'))$('openSettings').onclick=()=>post({c:'openSettings'});
if($('guardOn'))$('guardOn').onclick=()=>post({c:'guard',v:true});
if($('guardOff'))$('guardOff').onclick=()=>post({c:'guard',v:false});
if($('sess'))$('sess').onchange=()=>post({c:'session',v:$('sess').value});
document.querySelectorAll('[data-copy]').forEach(b=>b.onclick=()=>post({c:'copy',v:b.dataset.copy}));
document.querySelectorAll('[data-apply]').forEach(b=>b.onclick=()=>post({c:'apply',v:JSON.parse(b.dataset.apply)}));
document.querySelectorAll('[data-untrack]').forEach(b=>b.onclick=()=>post({c:'untrack',v:b.dataset.untrack}));
</script></body></html>`;
}

// ---------------------------------------------------------------- markdown export
function markdown({ rep, t, days, scopeLabel, showTitles }) {
  const M = t.md; const L = [];
  const title = (s, i) => (showTitles ? s.title || '(untitled)' : M.session(i + 1));
  L.push(M.title(new Date().toLocaleDateString('sv')), '', M.period(days, scopeLabel), '');
  L.push(`## ${M.verdict}`, '', rep.headline.healthy ? t.headlineGood : t.headlineCause[rep.headline.cause]);
  if (!rep.headline.healthy && rep.headline.savingPct >= 5) L.push('', t.saving(rep.headline.savingPct));
  if (rep.trend) L.push('', Math.abs(rep.trend.pct) < 5 ? t.trendFlat(rep.days) : rep.trend.pct > 0 ? t.trendUp(rep.trend.pct, rep.days) : t.trendDown(rep.trend.pct, rep.days));
  if (rep.quota && rep.quota.week && rep.quota.week.livePct != null) L.push('', t.quotaOn(rep.quota.week));
  L.push('', `## ${M.health}`, '');
  for (const m of rep.metrics) L.push(`- **${t.metric[m.id].name}** — ${t.level[m.level]}: ${t.metric[m.id].desc(m.value, m)}`);
  L.push('', `## ${M.actions}`, '');
  for (const a of rep.actions) { const d = t.action[a.id](a); L.push(`- **${d.t}** — ${d.b}`); }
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

module.exports = { html, page, markdown };
