// VS Code integration only. All transcript analysis lives in engine.ts and runs on a background
// thread (worker.ts), so VS Code never freezes. The classes in src/ext/ show results and store state;
// this file creates them and wires them together.

import * as vscode from 'vscode';
import type { ExtensionContext } from 'vscode';
import { EngineClient } from './ext/engine-client';
import { Store } from './ext/store';
import { Insights } from './ext/insights';
import { Commands } from './ext/commands';
import { Panel } from './ext/panel';
import { StatusBar } from './ext/status-bar';
import { Notices } from './ext/notices';

class WhyLimit {
  private readonly engine = new EngineClient();
  private readonly store: Store;
  private readonly insights: Insights;
  private readonly commands: Commands;
  private readonly panel: Panel;
  private readonly statusBar: StatusBar;
  private readonly notices: Notices;

  constructor(private readonly ctx: ExtensionContext) {
    this.store = new Store(ctx.globalState);
    this.insights = new Insights(this.engine, this.store);
    // The classes need each other to redraw, so they call back through these two functions.
    const refresh = { panel: () => { this.panel.render(); }, status: () => { this.statusBar.update(); } };
    this.commands = new Commands(this.engine, this.insights, this.store, refresh);
    this.panel = new Panel(this.insights, this.store, this.commands, refresh);
    this.statusBar = new StatusBar(this.engine, this.store, this.commands);
    this.notices = new Notices(this.engine, this.insights, this.store, this.commands, () => { this.panel.open(); });
  }

  start() {
    const { ctx, statusBar, panel, notices, insights, commands } = this;
    setTimeout(() => statusBar.update().then(() => notices.welcomeOnce()), 2000);
    setTimeout(() => notices.weeklyDigest().catch(() => {}), 20000);
    setTimeout(() => insights.updateHistory(), 45000); // the first fill takes a few seconds; it runs in the background anyway
    const timer = setInterval(() => { statusBar.update(); if (vscode.window.state.focused) panel.refreshIfStale(); }, 15 * 1000);
    const weekly = setInterval(() => { notices.weeklyDigest().catch(() => {}); insights.updateHistory(); }, 6 * 3600e3);

    ctx.subscriptions.push(statusBar, { dispose: () => { clearInterval(timer); clearInterval(weekly); } },
      vscode.commands.registerCommand('whylimit.open', () => panel.open()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (['contextWarnK', 'contextAlertK', 'extraDirs'].some((k) => e.affectsConfiguration(`whylimit.${k}`))) {
          statusBar.resetLevel(); statusBar.update(); panel.render(true);
        }
      }),
      vscode.commands.registerCommand('whylimit.calibrate', () => commands.calibrate()),
      vscode.commands.registerCommand('whylimit.handoff', () => commands.copyHandoff()),
      vscode.commands.registerCommand('whylimit.export', () => commands.exportReport()),
      vscode.commands.registerCommand('whylimit.guardOn', () => commands.setGuard(true)),
      vscode.commands.registerCommand('whylimit.guardOff', () => commands.setGuard(false)),
      vscode.commands.registerCommand('whylimit.keepHistory', () => commands.keepHistory()));
  }

  /** Small API for the integration tests (test/integration); not used by the extension itself. */
  testApi() {
    const { panel, statusBar, engine } = this;
    return {
      render: () => panel.settled(),
      updateStatus: () => statusBar.update(),
      html: () => panel.html,
      statusText: () => statusBar.text,
      usesWorker: () => engine.usesWorker,
      engine: (fn: any, ...args: any[]) => (engine as any).call(fn, ...args),
      shutdown: () => this.dispose(),
    };
  }

  dispose() { this.engine.dispose(); }
}

let app: WhyLimit | undefined;

function activate(ctx: ExtensionContext) {
  app = new WhyLimit(ctx);
  app.start();
  return { _test: app.testApi() };
}

function deactivate() {
  app?.dispose();
  app = undefined;
}

export { activate, deactivate };
