// The analysis the panel, the export and the weekly digest show: engine results plus what the extension stores.

import { guardInstalled, guardCount } from '../settings';
import { conf } from './config';
import type { EngineClient } from './engine-client';
import type { Store } from './store';
import type { PanelData } from '../types';

class Insights {
  /** The session picked in the panel's drill-down. */
  selectedSession: string | null = null;
  private historyRanOn = '';

  constructor(private readonly engine: EngineClient, private readonly store: Store) {}

  async compute(days?: number): Promise<PanelData> {
    const { store } = this;
    const res = await this.engine.call('compute', conf(), { applied: store.applied(), dismissed: store.dismissed(), calib: store.calib(), days });
    await store.persist(res);
    return { ...res, state: { ...res.state, guard: { installed: guardInstalled(), count: guardCount() }, session: this.selectedSession } };
  }

  /** Daily summaries, at most once a day, in the background. */
  async updateHistory() {
    const today = new Date().toLocaleDateString('sv');
    if (this.historyRanOn === today) return;
    this.historyRanOn = today;
    try { await this.engine.call('updateHistory', conf()); } catch { this.historyRanOn = ''; }
  }
}

export { Insights };
