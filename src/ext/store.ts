// What the extension remembers between sessions (VS Code's globalState).

import type { Memento } from 'vscode';
import type { AppliedEntry, CalibPoint } from '../types';

class Store {
  constructor(private readonly state: Memento) {}

  applied(): AppliedEntry[] { return this.state.get('whylimit.applied', []); }
  dismissed(): string[] { return this.state.get('whylimit.autoDismissed', []); }
  calib(): CalibPoint[] { return this.state.get('whylimit.calib', []); }
  set(key: string, value: unknown) { return this.state.update(`whylimit.${key}`, value); }
  get<V>(key: string) { return this.state.get<V>(`whylimit.${key}`); }

  /** Persist what the engine found: new quota comparison points and auto-detected suggestions. */
  async persist(res: { calib?: CalibPoint[] | null; added?: AppliedEntry[] } | null | undefined) {
    if (res && res.calib) await this.set('calib', res.calib);
    if (res && res.added && res.added.length) {
      const have = new Set(this.applied().map((x) => x.key));
      await this.set('applied', [...this.applied(), ...res.added.filter((x) => !have.has(x.key))]);
    }
  }
}

export { Store };
