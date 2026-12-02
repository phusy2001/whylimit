// The insights panel (a webview) and the messages it sends back.

import * as vscode from 'vscode';
import { html, page } from '../render';
import { LANGS } from '../i18n';
import { cfg, T } from './config';
import type { Commands, Refresh } from './commands';
import type { Insights } from './insights';
import type { Store } from './store';
import type { WebviewMessage } from '../types';

const STALE_MS = 5 * 60 * 1000;

class Panel {
  private view: vscode.WebviewPanel | undefined;
  private renderedAt = 0;
  private renderSeq = 0;
  private latest: Promise<void> = Promise.resolve();
  private lastHtml = '';

  constructor(
    private readonly insights: Insights,
    private readonly store: Store,
    private readonly commands: Commands,
    private readonly refresh: Refresh,
  ) {}

  /** The last page shown (for tests). */
  get html() { return this.lastHtml; }

  open() {
    if (this.view) { this.view.reveal(); return this.render(); }
    const view = vscode.window.createWebviewPanel('whylimit', 'WhyLimit', vscode.ViewColumn.Beside, { enableScripts: true, retainContextWhenHidden: true });
    this.view = view;
    view.onDidDispose(() => { this.view = undefined; });
    view.onDidChangeViewState(() => this.refreshIfStale());
    view.webview.onDidReceiveMessage((m: WebviewMessage) => this.onMessage(m));
    return this.render();
  }

  /** Renders the panel. `quiet`: background refresh, keep the current page on screen instead of the "Analyzing…" placeholder. */
  render(quiet = false) {
    this.latest = this.doRender(quiet);
    return this.latest;
  }

  /** Render, then wait until no newer render (e.g. the refresh when the panel becomes visible) is running. */
  async settled() {
    await this.render();
    let p;
    do { p = this.latest; await p; } while (p !== this.latest);
  }

  /** Refresh in the background when the panel is on screen and its data is older than STALE_MS. */
  refreshIfStale() {
    if (this.view && this.view.visible && Date.now() - this.renderedAt > STALE_MS) this.render(true);
  }

  private async doRender(quiet: boolean) {
    const view = this.view;
    if (!view) return;
    const t = T();
    const my = ++this.renderSeq;
    if (!quiet) view.webview.html = page(t, `<p>${t.analyzing}</p>`);
    try {
      const c = await this.insights.compute();
      if (!this.view || my !== this.renderSeq) return; // a newer render started meanwhile
      this.lastHtml = html({ ...c, t });
      view.webview.html = this.lastHtml;
      this.renderedAt = Date.now();
    } catch (e) {
      this.lastHtml = page(t, `<pre>${String((e as any).stack || e).replace(/</g, '&lt;')}</pre>`);
      if (this.view && my === this.renderSeq) view.webview.html = this.lastHtml;
    }
  }

  private async onMessage(m: WebviewMessage) {
    const { store, commands } = this;
    const c = cfg(); const G = vscode.ConfigurationTarget.Global;
    switch (m.c) {
      case 'days': await c.update('days', m.v, G); break;
      case 'scope': await c.update('scope', m.v === 'all' ? 'all' : 'workspace', G); break;
      case 'lang': if (typeof m.v === 'string' && m.v in LANGS) await c.update('language', m.v, G); break;
      case 'session': this.insights.selectedSession = m.v; break;
      case 'copy': await vscode.env.clipboard.writeText(String(m.v)); vscode.window.showInformationMessage(T().copied); return;
      case 'calibrate': return commands.calibrate();
      case 'export': return commands.exportReport();
      case 'guard': return commands.setGuard(!!m.v);
      case 'keepHistory': return commands.keepHistory();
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
    this.refresh.panel(); this.refresh.status();
  }
}

export { Panel };
