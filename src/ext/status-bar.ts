// The status bar item: context size of the busiest session, plus how close the limits are.

import * as vscode from 'vscode';
import { isLive, isPaced, shownUnseen } from '../quota';
import { costMode } from '../costmode';
import { RANK } from '../constants';
import { T, conf } from './config';
import type { Commands } from './commands';
import type { EngineClient } from './engine-client';
import type { Store } from './store';
import type { StatusResult } from '../types';

class StatusBar {
  readonly item: vscode.StatusBarItem;
  private lastLevel = 'idle';
  private running: Promise<void> | null = null;

  constructor(
    private readonly engine: EngineClient,
    private readonly store: Store,
    private readonly commands: Commands,
  ) {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 50);
    this.item.command = 'whylimit.open';
    this.item.show();
  }

  get text() { return this.item.text; }

  /** Forget the level, so the next update can alert again. */
  resetLevel() { this.lastLevel = 'idle'; }

  /** One update at a time: a call during a running update waits for that one instead of queuing another. */
  update() {
    if (!this.running) this.running = this.doUpdate().finally(() => { this.running = null; });
    return this.running;
  }

  dispose() { this.item.dispose(); }

  private async doUpdate() {
    const { item } = this;
    try {
      const t = T();
      const res = await this.engine.call('status', conf(), { calib: this.store.calib() });
      await this.store.persist(res);
      const { sessions, Q } = res;
      this.notifySpike(res.spike);
      // Several sessions at once: show the one that costs most per turn (highest level, then longest).
      const worst = [...sessions].sort((a, b) => RANK[b.level] - RANK[a.level] || b.ctx - a.ctx)[0];
      const lim = worst ? worst.lim : res.defaults;
      let tip = t.status.tip + '\n' + t.status.tipLimits(Math.round(lim.warn / 1000), Math.round(lim.alert / 1000), lim);
      if (sessions.length > 1) tip += '\n' + t.status.tipSessions(sessions.length) + '\n' + sessions.map((s) => t.status.tipSession(s)).join('\n');
      if (Q && (Q.five || Q.week)) tip += '\n' + t.status.tipQuota(isLive(Q.five) ? Q.five : null, isLive(Q.week) ? Q.week : null);
      if (Q && isPaced(Q.week)) tip += '\n' + t.status.tipPace(Q.week);
      const uw = Q && isLive(Q.week) ? shownUnseen(Q.week) : null;
      const u5 = Q && isLive(Q.five) ? shownUnseen(Q.five) : null;
      if (uw) tip += '\n' + t.status.tipUnseen(uw, true);
      if (u5) tip += '\n' + t.status.tipUnseen(u5, false);
      const hasQuota = Q && ((Q.five && Q.five.livePct != null) || (Q.week && Q.week.livePct != null));
      if (!hasQuota && res.signedIn !== false) tip += '\n' + t.status.tipNoQuota;
      const mode = costMode(res.signedIn, Q);
      tip += `\n${t.costLabel[mode]}: ${mode === 'api' ? t.costTip.api : t.costTip.equivalent}`;
      item.tooltip = tip;
      if (!worst) {
        item.text = `$(graph) ${t.status.idle}`; item.backgroundColor = undefined; this.lastLevel = 'idle';
        return;
      }
      const k = Math.round(worst.ctx / 1000);
      const lvl = worst.level;
      const more = sessions.length > 1 ? t.status.more(sessions.length - 1) : '';
      // Close to a limit: say so in the status bar itself, not only in the tooltip.
      const five = Q?.five?.livePct ?? 0, wk = Q?.week?.livePct ?? 0;
      const near = five >= 80 ? t.status.near5(Math.round(five)) : wk >= 90 ? t.status.nearWeek(Math.round(wk)) : '';
      item.text = `$(graph) ${t.status[lvl](k)}${more}${near}`;
      item.backgroundColor = lvl === 'bad' ? new vscode.ThemeColor('statusBarItem.errorBackground')
        : lvl === 'warn' ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
      const was = this.lastLevel; this.lastLevel = lvl;
      if (lvl === 'bad' && was !== 'bad') this.alert(k); // once per transition into "too long"
    } catch { /* keep the previous status */ }
  }

  /** At most once per day: today costs far more than a typical day. Not awaited, like alert(). */
  private notifySpike(spike: StatusResult['spike']) {
    if (!spike) return;
    const day = new Date().toLocaleDateString('sv');
    if (this.store.get<string>('spikeDay') === day) return;
    void this.store.set('spikeDay', day);
    const t = T();
    vscode.window.showWarningMessage(t.status.spikeAlert(spike.ratio), t.btnOpen).then((pick) => {
      if (pick === t.btnOpen) void vscode.commands.executeCommand('whylimit.open');
    }, () => {});
  }

  /** Not awaited by the caller: the notification can stay open for a long time and must not hold up status updates. */
  private alert(k: number) {
    const t = T();
    vscode.window.showWarningMessage(t.status.alert(k), t.status.alertBtn, t.status.alertHandoff).then(async (pick) => {
      if (pick === t.status.alertBtn) { await vscode.env.clipboard.writeText('/compact'); vscode.window.showInformationMessage(t.copied); }
      if (pick === t.status.alertHandoff) await this.commands.copyHandoff();
    }, () => {});
  }
}

export { StatusBar };
