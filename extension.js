'use strict';
// VS Code integration only. All transcript analysis lives in engine.js and runs on a background
// thread (worker.js), so VS Code never freezes; this file shows results and stores state.
const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { ROUTINE_SKILLS } = require('./analyzer');
const { prune } = require('./quota');
const { readClaudeState } = require('./claude-state');
const { html, page, markdown } = require('./render');
const i18n = require('./i18n');

const DAY = 864e5;
let panel;
let status;
let lastLevel = 'idle';
let selectedSession = null;
let ctxRef;
let lastHtml = ''; // for tests

const SETTINGS = path.join(os.homedir(), '.claude', 'settings.json');
const GUARD_LOG = path.join(os.homedir(), '.claude', 'whylimit', 'guard.log');
const GUARD_SCRIPT = path.join(__dirname, 'hooks', 'bash-guard.js');

const cfg = () => vscode.workspace.getConfiguration('whylimit');
const T = () => i18n.get(cfg().get('language', 'en'));
const wsFolder = () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
const projectName = () => (wsFolder() ? path.basename(wsFolder()) : '');
const expandHome = (p) => (p && p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);

/** Everything engine.js needs from the settings. */
const conf = () => ({
  workspace: wsFolder() || '',
  projectName: projectName(),
  scope: cfg().get('scope', 'workspace'),
  days: cfg().get('days', 7),
  extraDirs: (cfg().get('extraDirs', []) || []).map(expandHome),
  warnK: cfg().get('contextWarnK', 0),
  alertK: cfg().get('contextAlertK', 0),
  routineSkills: cfg().get('routineSkills', ROUTINE_SKILLS),
});

// ------------------------------------------------------------------ stored state
const store = {
  applied: () => ctxRef.globalState.get('whylimit.applied', []),
  dismissed: () => ctxRef.globalState.get('whylimit.autoDismissed', []),
  calib: () => ctxRef.globalState.get('whylimit.calib', []),
  set: (k, v) => ctxRef.globalState.update(`whylimit.${k}`, v),
};
/** Persist what the engine found: new quota comparison points and auto-detected suggestions. */
async function persist(res) {
  if (res && res.calib) await store.set('calib', res.calib);
  if (res && res.added && res.added.length) {
    const have = new Set(store.applied().map((x) => x.key));
    await store.set('applied', [...store.applied(), ...res.added.filter((x) => !have.has(x.key))]);
  }
}

// ------------------------------------------------------------------ engine on a background thread
let worker = null; let workerFailed = false; let seq = 0;
const pending = new Map();
function startWorker() {
  if (worker || workerFailed) return;
  try {
    const { Worker } = require('worker_threads');
    worker = new Worker(path.join(__dirname, 'worker.js'));
    worker.on('message', ({ id, result, error }) => {
      const p = pending.get(id); if (!p) return;
      pending.delete(id);
      if (error) p.reject(new Error(error)); else p.resolve(result);
    });
    const fail = (e) => {
      for (const p of pending.values()) p.reject(e instanceof Error ? e : new Error(String(e)));
      pending.clear(); worker = null;
    };
    worker.on('error', fail);
    worker.on('exit', (code) => { if (code !== 0) fail(new Error(`worker exited with ${code}`)); worker = null; });
  } catch { workerFailed = true; worker = null; }
}
/** Call an engine.js function; falls back to the extension host thread if no worker can start. */
function engine(fn, ...args) {
  startWorker();
  if (!worker) return Promise.resolve().then(() => require('./engine')[fn](...args));
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, fn, args });
  });
}

// ------------------------------------------------------------------ settings.json helpers
function readSettings() {
  if (!fs.existsSync(SETTINGS)) return {};
  return JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));
}
function writeSettings(s) {
  if (fs.existsSync(SETTINGS)) fs.copyFileSync(SETTINGS, `${SETTINGS}.bak-whylimit-${Date.now()}`);
  fs.mkdirSync(path.dirname(SETTINGS), { recursive: true });
  fs.writeFileSync(SETTINGS, JSON.stringify(s, null, 2) + '\n');
}

// ------------------------------------------------------------------ reminder hook
const isGuard = (h) => h && typeof h.command === 'string' && h.command.includes('bash-guard.js') && h.command.includes('whylimit');
function guardInstalled() {
  try {
    const s = readSettings();
    return ((s.hooks && s.hooks.PostToolUse) || []).some((m) => (m.hooks || []).some(isGuard));
  } catch { return false; }
}
function guardCount() {
  try {
    const since = Date.now() - 7 * DAY;
    return fs.readFileSync(GUARD_LOG, 'utf8').split('\n').filter((l) => { try { return JSON.parse(l).t >= since; } catch { return false; } }).length;
  } catch { return 0; }
}
/**
 * Absolute path of the `node` that Claude Code's hooks would find, looked up through the user's
 * login shell (VS Code started from the Dock has a shorter PATH). null when there is none.
 */
function findNode() {
  return new Promise((resolve) => {
    const [cmd, args] = process.platform === 'win32' ? ['where', ['node']] : [process.env.SHELL || '/bin/sh', ['-lc', 'command -v node']];
    execFile(cmd, args, { timeout: 8000 }, (err, out) => {
      const p = err ? '' : String(out).split(/\r?\n/).map((x) => x.trim()).find(Boolean);
      resolve(p || null);
    });
  });
}
async function setGuard(on) {
  const t = T();
  let s;
  try { s = readSettings(); } catch { return vscode.window.showErrorMessage(t.guardBadSettings); }
  let node = null;
  if (on) {
    node = await findNode();
    if (!node) return vscode.window.showErrorMessage(t.guardNoNode);
    const ok = await vscode.window.showWarningMessage(t.guardConfirm, { modal: true }, t.guardConfirmBtn);
    if (ok !== t.guardConfirmBtn) return;
  }
  s.hooks = s.hooks || {};
  const list = (s.hooks.PostToolUse || []).map((m) => ({ ...m, hooks: (m.hooks || []).filter((h) => !isGuard(h)) })).filter((m) => m.hooks.length);
  // The absolute node path keeps the hook working whatever PATH Claude Code runs it with.
  if (on) list.push({ matcher: 'Bash', hooks: [{ type: 'command', command: `"${node}" "${GUARD_SCRIPT}"` }] });
  if (list.length) s.hooks.PostToolUse = list; else delete s.hooks.PostToolUse;
  if (!Object.keys(s.hooks).length) delete s.hooks;
  writeSettings(s);
  vscode.window.showInformationMessage(on ? t.guardInstalled : t.guardRemoved);
  render();
}

// ------------------------------------------------------------------ history retention
async function keepHistory() {
  const t = T();
  const ok = await vscode.window.showWarningMessage(t.keepConfirm, { modal: true }, t.btnKeep);
  if (ok !== t.btnKeep) return;
  let s; try { s = readSettings(); } catch { return vscode.window.showErrorMessage(t.guardBadSettings); }
  s.cleanupPeriodDays = 90;
  writeSettings(s);
  vscode.window.showInformationMessage(t.keepDone);
  render();
}
let historyRanOn = '';
/** Daily summaries, at most once a day, in the background. */
async function updateHistory() {
  const today = new Date().toLocaleDateString('sv');
  if (historyRanOn === today) return;
  historyRanOn = today;
  try { await engine('updateHistory', conf()); } catch { historyRanOn = ''; }
}

// ------------------------------------------------------------------ panel
async function compute(days) {
  const res = await engine('compute', conf(), { applied: store.applied(), dismissed: store.dismissed(), calib: store.calib(), days });
  await persist(res);
  res.state.guard = { installed: guardInstalled(), count: guardCount() };
  res.state.session = selectedSession;
  return res;
}

const STALE_MS = 5 * 60 * 1000;
let renderedAt = 0; let renderSeq = 0; let latestRender = Promise.resolve();
/** quiet: background refresh, keep the current page on screen instead of the "Analyzing…" placeholder. */
function render(quiet = false) {
  latestRender = doRender(quiet);
  return latestRender;
}
async function doRender(quiet) {
  if (!panel) return;
  const t = T();
  const my = ++renderSeq;
  if (!quiet) panel.webview.html = page(t, `<p>${t.analyzing}</p>`);
  try {
    const c = await compute();
    if (!panel || my !== renderSeq) return; // a newer render started meanwhile
    lastHtml = html({ ...c, t });
    panel.webview.html = lastHtml;
    renderedAt = Date.now();
  } catch (e) {
    lastHtml = page(t, `<pre>${String(e.stack || e).replace(/</g, '&lt;')}</pre>`);
    if (panel && my === renderSeq) panel.webview.html = lastHtml;
  }
}
/** Refresh in the background when the panel is on screen and its data is older than STALE_MS. */
function refreshIfStale() {
  if (panel && panel.visible && Date.now() - renderedAt > STALE_MS) render(true);
}

function openPanel() {
  if (panel) { panel.reveal(); return render(); }
  panel = vscode.window.createWebviewPanel('whylimit', 'WhyLimit', vscode.ViewColumn.Beside, { enableScripts: true, retainContextWhenHidden: true });
  panel.onDidDispose(() => { panel = undefined; });
  panel.onDidChangeViewState(refreshIfStale);
  panel.webview.onDidReceiveMessage(async (m) => {
    const c = cfg(); const G = vscode.ConfigurationTarget.Global;
    switch (m.c) {
      case 'days': await c.update('days', m.v, G); break;
      case 'scope': await c.update('scope', m.v === 'all' ? 'all' : 'workspace', G); break;
      case 'lang': await c.update('language', c.get('language', 'en') === 'vi' ? 'en' : 'vi', G); break;
      case 'session': selectedSession = m.v; break;
      case 'copy': await vscode.env.clipboard.writeText(String(m.v)); vscode.window.showInformationMessage(T().copied); return;
      case 'calibrate': return calibrate();
      case 'export': return exportReport();
      case 'guard': return setGuard(!!m.v);
      case 'keepHistory': return keepHistory();
      case 'openSettings': return vscode.commands.executeCommand('workbench.action.openSettings', 'whylimit.extraDirs');
      case 'apply': {
        const a = { id: m.v.id, server: m.v.server || null };
        const key = a.id + (a.server ? ':' + a.server : '');
        await store.set('applied', [...store.applied().filter((x) => x.key !== key), { key, a, at: Date.now() }]);
        break;
      }
      case 'untrack': {
        const x = store.applied().find((y) => y.key === m.v);
        if (x && x.auto) await store.set('autoDismissed', [...store.dismissed(), m.v]);
        await store.set('applied', store.applied().filter((y) => y.key !== m.v));
        break;
      }
      default: break;
    }
    render(); updateStatus();
  });
  render();
}

// ------------------------------------------------------------------ commands
async function calibrate() {
  const t = T();
  const util = readClaudeState().util;
  if (util && Date.now() - util.fetchedAt < DAY) {
    const go = await vscode.window.showInformationMessage(t.calibrate.autoNote, { modal: true }, t.btnCalibrate);
    if (go !== t.btnCalibrate) return;
  }
  const input = await vscode.window.showInputBox({ prompt: t.calibrate.prompt, validateInput: (v) => (Number(v) > 0 && Number(v) <= 100 ? null : t.calibrate.invalid) });
  if (!input) return;
  if (!(await engine('lastWeekTotal', conf()))) return vscode.window.showWarningMessage(t.calibrate.noData);
  const p = Number(input);
  // Manual points use a rolling 7-day window (the reset time is unknown).
  await store.set('calib', prune([...store.calib(), { t: Date.now(), kind: 'manual', week: { pct: p, resetsAt: null }, five: null }]));
  vscode.window.showInformationMessage(t.calibrate.done(p));
  render(); updateStatus();
}

async function exportReport(days) {
  const t = T();
  const c = await compute(days);
  const scopeLabel = c.scope === 'workspace' ? t.scopeProject(c.projectName) : t.scopeAll;
  const md = markdown({ rep: c.rep, t, days: c.days, scopeLabel, showTitles: cfg().get('exportSessionTitles', false) });
  const def = vscode.Uri.file(path.join(os.homedir(), 'Documents', `whylimit-${new Date().toLocaleDateString('sv')}.md`));
  const uri = await vscode.window.showSaveDialog({ defaultUri: def, filters: { Markdown: ['md'] } });
  if (!uri) return;
  fs.writeFileSync(uri.fsPath, md);
  const open = await vscode.window.showInformationMessage(t.exported(uri.fsPath), t.btnOpen);
  if (open) vscode.window.showTextDocument(uri);
}

async function copyHandoff() {
  const t = T();
  const f = await engine('handoff', conf());
  if (!f || !f.ctx) return vscode.window.showInformationMessage(t.handoffNone);
  await vscode.env.clipboard.writeText(t.handoffText(f));
  vscode.window.showInformationMessage(t.copied);
}

// ------------------------------------------------------------------ status bar
const RANK = { ok: 0, warn: 1, bad: 2 };
let statusRun = null;
/** One update at a time: a call during a running update waits for that one instead of queuing another. */
function updateStatus() {
  if (!statusRun) statusRun = doUpdateStatus().finally(() => { statusRun = null; });
  return statusRun;
}
async function doUpdateStatus() {
  try {
    const t = T();
    const res = await engine('status', conf(), { calib: store.calib() });
    await persist(res);
    const { sessions, Q } = res;
    // Several sessions at once: show the one that costs most per turn (highest level, then longest).
    const worst = [...sessions].sort((a, b) => RANK[b.level] - RANK[a.level] || b.ctx - a.ctx)[0];
    const lim = worst ? worst.lim : res.defaults;
    let tip = t.status.tip + '\n' + t.status.tipLimits(Math.round(lim.warn / 1000), Math.round(lim.alert / 1000), lim);
    if (sessions.length > 1) tip += '\n' + t.status.tipSessions(sessions.length) + '\n' + sessions.map((s) => t.status.tipSession(s)).join('\n');
    if (Q && (Q.five || Q.week)) tip += '\n' + t.status.tipQuota(Q.five && Q.five.livePct != null ? Q.five : null, Q.week && Q.week.livePct != null ? Q.week : null);
    if (Q && Q.week && Q.week.todayPct != null) tip += '\n' + t.status.tipPace(Q.week);
    const hasQuota = Q && ((Q.five && Q.five.livePct != null) || (Q.week && Q.week.livePct != null));
    if (!hasQuota && res.signedIn !== false) tip += '\n' + t.status.tipNoQuota;
    status.tooltip = tip;
    if (!worst) {
      status.text = `$(graph) ${t.status.idle}`; status.backgroundColor = undefined; lastLevel = 'idle';
      return;
    }
    const k = Math.round(worst.ctx / 1000);
    const lvl = worst.level;
    const more = sessions.length > 1 ? t.status.more(sessions.length - 1) : '';
    // Close to a limit: say so in the status bar itself, not only in the tooltip.
    const near = Q && Q.five && Q.five.livePct >= 80 ? t.status.near5(Math.round(Q.five.livePct))
      : Q && Q.week && Q.week.livePct >= 90 ? t.status.nearWeek(Math.round(Q.week.livePct)) : '';
    status.text = `$(graph) ${t.status[lvl](k)}${more}${near}`;
    status.backgroundColor = lvl === 'bad' ? new vscode.ThemeColor('statusBarItem.errorBackground')
      : lvl === 'warn' ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
    const was = lastLevel; lastLevel = lvl;
    if (lvl === 'bad' && was !== 'bad') { // alert once per transition into "too long"
      // Not awaited: the notification can stay open for a long time and must not hold up status updates.
      vscode.window.showWarningMessage(t.status.alert(k), t.status.alertBtn, t.status.alertHandoff).then(async (pick) => {
        if (pick === t.status.alertBtn) { await vscode.env.clipboard.writeText('/compact'); vscode.window.showInformationMessage(t.copied); }
        if (pick === t.status.alertHandoff) await copyHandoff();
      }, () => {});
    }
  } catch { /* keep the previous status */ }
}

// ------------------------------------------------------------------ first run
/** Once per install: say what WhyLimit found, and offer to keep more history while it still exists. */
async function welcomeOnce() {
  if (ctxRef.globalState.get('whylimit.welcomed')) return;
  let w; try { w = await engine('welcome', conf()); } catch { return; }
  await ctxRef.globalState.update('whylimit.welcomed', Date.now());
  const t = T();
  const short = w.sessions && w.retention && w.retention.days < 60;
  const btns = w.sessions ? [t.btnWelcomeOpen, ...(short ? [t.btnKeep] : [])] : [];
  const msg = w.sessions ? t.welcome(w) + (short ? ' ' + t.welcomeShort(w.retention.days) : '') : t.welcomeEmpty;
  const pick = await vscode.window.showInformationMessage(msg, ...btns);
  if (pick === t.btnWelcomeOpen) openPanel();
  if (pick === t.btnKeep) keepHistory();
}

// ------------------------------------------------------------------ weekly digest
async function weeklyDigest() {
  const last = ctxRef.globalState.get('whylimit.lastWeekly');
  if (!last) { await ctxRef.globalState.update('whylimit.lastWeekly', Date.now()); return; } // first install: start the clock
  if (Date.now() - last < 7 * DAY) return;
  await ctxRef.globalState.update('whylimit.lastWeekly', Date.now());
  const t = T();
  const { rep } = await compute(7);
  if (rep.empty) return;
  const h = rep.headline.healthy ? t.headlineGood : t.headlineCause[rep.headline.cause];
  const tr = rep.trend ? (Math.abs(rep.trend.pct) < 5 ? t.trendFlat(7) : rep.trend.pct > 0 ? t.trendUp(rep.trend.pct, 7) : t.trendDown(rep.trend.pct, 7)) : '';
  const pick = await vscode.window.showInformationMessage(t.weeklyNotify(h, tr), t.btnOpen, t.btnExport);
  if (pick === t.btnOpen) openPanel();
  if (pick === t.btnExport) exportReport(7);
}

function activate(ctx) {
  ctxRef = ctx;
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 50);
  status.command = 'whylimit.open';
  status.show();
  setTimeout(() => updateStatus().then(welcomeOnce), 2000);
  setTimeout(() => weeklyDigest().catch(() => {}), 20000);
  setTimeout(updateHistory, 45000); // the first fill takes a few seconds; it runs in the background anyway
  const timer = setInterval(() => { updateStatus(); if (vscode.window.state.focused) refreshIfStale(); }, 15 * 1000);
  const weekly = setInterval(() => { weeklyDigest().catch(() => {}); updateHistory(); }, 6 * 3600e3);

  ctx.subscriptions.push(status, { dispose: () => { clearInterval(timer); clearInterval(weekly); } },
    vscode.commands.registerCommand('whylimit.open', openPanel),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (['contextWarnK', 'contextAlertK', 'extraDirs'].some((k) => e.affectsConfiguration(`whylimit.${k}`))) {
        lastLevel = 'idle'; updateStatus(); render(true);
      }
    }),
    vscode.commands.registerCommand('whylimit.calibrate', calibrate),
    vscode.commands.registerCommand('whylimit.handoff', copyHandoff),
    vscode.commands.registerCommand('whylimit.export', () => exportReport()),
    vscode.commands.registerCommand('whylimit.guardOn', () => setGuard(true)),
    vscode.commands.registerCommand('whylimit.guardOff', () => setGuard(false)),
    vscode.commands.registerCommand('whylimit.keepHistory', keepHistory));

  // Small API for the integration tests (test/integration); not used by the extension itself.
  return {
    _test: {
      /** Render, then wait until no newer render (e.g. the refresh when the panel becomes visible) is running. */
      render: async () => { await render(); let p; do { p = latestRender; await p; } while (p !== latestRender); },
      updateStatus: () => updateStatus(),
      html: () => lastHtml,
      statusText: () => status.text,
      usesWorker: () => !!worker,
      engine: (fn, ...args) => engine(fn, ...args),
      shutdown: () => deactivate(),
    },
  };
}

function deactivate() {
  if (worker) { worker.terminate(); worker = null; }
}
module.exports = { activate, deactivate };
