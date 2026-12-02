// Messages the extension starts by itself: the first-run welcome and the weekly digest.

import * as vscode from 'vscode';
import { DAY } from '../constants';
import { T, conf } from './config';
import type { Commands } from './commands';
import type { EngineClient } from './engine-client';
import type { Insights } from './insights';
import type { Store } from './store';

class Notices {
  constructor(
    private readonly engine: EngineClient,
    private readonly insights: Insights,
    private readonly store: Store,
    private readonly commands: Commands,
    private readonly openPanel: () => void,
  ) {}

  /** Once per install: say what WhyLimit found, and offer to keep more history while it still exists. */
  async welcomeOnce() {
    if (this.store.get('welcomed')) return;
    let w; try { w = await this.engine.call('welcome', conf()); } catch { return; }
    await this.store.set('welcomed', Date.now());
    const t = T();
    const short = w.sessions && w.retention && w.retention.days < 60;
    const btns = w.sessions ? [t.btnWelcomeOpen, ...(short ? [t.btnKeep] : [])] : [];
    const msg = w.sessions ? t.welcome(w) + (short ? ' ' + t.welcomeShort(w.retention.days) : '') : t.welcomeEmpty;
    const pick = await vscode.window.showInformationMessage(msg, ...btns);
    if (pick === t.btnWelcomeOpen) this.openPanel();
    if (pick === t.btnKeep) this.commands.keepHistory();
  }

  /** At most once a week. */
  async weeklyDigest() {
    const last = this.store.get<number>('lastWeekly');
    if (!last) { await this.store.set('lastWeekly', Date.now()); return; } // first install: start the clock
    if (Date.now() - last < 7 * DAY) return;
    await this.store.set('lastWeekly', Date.now());
    const t = T();
    const { rep } = await this.insights.compute(7);
    if (rep.empty) return;
    const h = rep.headline.healthy ? t.headlineGood : t.headlineCause[rep.headline.cause];
    const tr = rep.trend ? (Math.abs(rep.trend.pct) < 5 ? t.trendFlat(7) : rep.trend.pct > 0 ? t.trendUp(rep.trend.pct, 7) : t.trendDown(rep.trend.pct, 7)) : '';
    const pick = await vscode.window.showInformationMessage(t.weeklyNotify(h, tr), t.btnOpen, t.btnExport);
    if (pick === t.btnOpen) this.openPanel();
    if (pick === t.btnExport) this.commands.exportReport(7);
  }
}

export { Notices };
