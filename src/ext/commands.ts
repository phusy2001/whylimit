// The actions the user can start: calibrate, export, hand-off, the reminder hook and history retention.

import * as vscode from 'vscode';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { prune } from '../quota';
import { readClaudeState } from '../claude-state';
import { markdown } from '../render';
import { DAY } from '../constants';
import { readSettings, writeSettings, withGuard, findNode } from '../settings';
import { cfg, T, conf } from './config';
import type { EngineClient } from './engine-client';
import type { Insights } from './insights';
import type { Store } from './store';

const GUARD_SCRIPT = path.join(__dirname, 'hooks', 'bash-guard.js');

/** What to redraw after an action changed something. */
interface Refresh { panel(): void; status(): void }

class Commands {
  constructor(
    private readonly engine: EngineClient,
    private readonly insights: Insights,
    private readonly store: Store,
    private readonly refresh: Refresh,
  ) {}

  async calibrate() {
    const t = T();
    const util = readClaudeState().util;
    if (util && Date.now() - util.fetchedAt < DAY) {
      const go = await vscode.window.showInformationMessage(t.calibrate.autoNote, { modal: true }, t.btnCalibrate);
      if (go !== t.btnCalibrate) return;
    }
    const input = await vscode.window.showInputBox({ prompt: t.calibrate.prompt, validateInput: (v) => (Number(v) > 0 && Number(v) <= 100 ? null : t.calibrate.invalid) });
    if (!input) return;
    if (!(await this.engine.call('lastWeekTotal', conf()))) return vscode.window.showWarningMessage(t.calibrate.noData);
    const p = Number(input);
    // Manual points use a rolling 7-day window (the reset time is unknown).
    await this.store.set('calib', prune([...this.store.calib(), { t: Date.now(), kind: 'manual', week: { pct: p, resetsAt: null }, five: null }]));
    vscode.window.showInformationMessage(t.calibrate.done(p));
    this.refresh.panel(); this.refresh.status();
  }

  async exportReport(days?: number) {
    const t = T();
    const c = await this.insights.compute(days);
    const scopeLabel = c.scope === 'workspace' ? t.scopeProject(c.projectName) : t.scopeAll;
    const md = markdown({ rep: c.rep, t, days: c.days, scopeLabel, showTitles: cfg().get('exportSessionTitles', false) });
    const def = vscode.Uri.file(path.join(os.homedir(), 'Documents', `whylimit-${new Date().toLocaleDateString('sv')}.md`));
    const uri = await vscode.window.showSaveDialog({ defaultUri: def, filters: { Markdown: ['md'] } });
    if (!uri) return;
    fs.writeFileSync(uri.fsPath, md);
    const open = await vscode.window.showInformationMessage(t.exported(uri.fsPath), t.btnOpen);
    if (open) vscode.window.showTextDocument(uri);
  }

  async copyHandoff() {
    const t = T();
    const f = await this.engine.call('handoff', conf());
    if (!f || !f.ctx) return vscode.window.showInformationMessage(t.handoffNone);
    await vscode.env.clipboard.writeText(t.handoffText(f));
    vscode.window.showInformationMessage(t.copied);
  }

  /** The reminder hook (settings.ts has the file logic). */
  async setGuard(on: boolean) {
    const t = T();
    let s;
    try { s = readSettings(); } catch { return vscode.window.showErrorMessage(t.guardBadSettings); }
    let node: string | null = null;
    if (on) {
      node = await findNode();
      if (!node) return vscode.window.showErrorMessage(t.guardNoNode);
      const ok = await vscode.window.showWarningMessage(t.guardConfirm, { modal: true }, t.guardConfirmBtn);
      if (ok !== t.guardConfirmBtn) return;
    }
    withGuard(s, on, node, GUARD_SCRIPT);
    writeSettings(s);
    vscode.window.showInformationMessage(on ? t.guardInstalled : t.guardRemoved);
    this.refresh.panel();
  }

  /** Ask Claude Code to keep 90 days of history. */
  async keepHistory() {
    const t = T();
    const ok = await vscode.window.showWarningMessage(t.keepConfirm, { modal: true }, t.btnKeep);
    if (ok !== t.btnKeep) return;
    let s; try { s = readSettings(); } catch { return vscode.window.showErrorMessage(t.guardBadSettings); }
    s.cleanupPeriodDays = 90;
    writeSettings(s);
    vscode.window.showInformationMessage(t.keepDone);
    this.refresh.panel();
  }
}

export { Commands };
export type { Refresh };
