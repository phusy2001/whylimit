// Runs engine.ts functions on a background thread (worker.ts), so VS Code never freezes.
// Falls back to the extension host thread if no worker can start.

import * as path from 'path';
import type { Worker } from 'worker_threads';
import type { EngineApi, WorkerResponse } from '../types';

/** The engine.ts functions, by name. */
type Api = { [K in keyof EngineApi]: EngineApi[K] extends (...a: any[]) => any ? EngineApi[K] : never };

class EngineClient {
  private worker: Worker | null = null;
  private failed = false;
  private seq = 0;
  private readonly pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();

  get usesWorker() { return !!this.worker; }

  /** Call an engine.ts function. */
  call<K extends keyof Api>(fn: K, ...args: Parameters<Api[K]>): Promise<ReturnType<Api[K]>> {
    this.start();
    const w = this.worker;
    if (!w) return Promise.resolve().then(() => (require('../engine') as any)[fn](...args));
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.pending.set(id, { resolve, reject });
      w.postMessage({ id, fn, args });
    });
  }

  dispose() {
    if (this.worker) { this.worker.terminate(); this.worker = null; }
  }

  private start() {
    if (this.worker || this.failed) return;
    try {
      const { Worker } = require('worker_threads');
      const w = new Worker(path.join(__dirname, 'worker.js')) as Worker;
      this.worker = w;
      w.on('message', ({ id, result, error }: WorkerResponse) => {
        const p = this.pending.get(id); if (!p) return;
        this.pending.delete(id);
        if (error) p.reject(new Error(error)); else p.resolve(result);
      });
      const fail = (e: unknown) => {
        for (const p of this.pending.values()) p.reject(e instanceof Error ? e : new Error(String(e)));
        this.pending.clear(); this.worker = null;
      };
      w.on('error', fail);
      w.on('exit', (code) => { if (code !== 0) fail(new Error(`worker exited with ${code}`)); this.worker = null; });
    } catch { this.failed = true; this.worker = null; }
  }
}

export { EngineClient };
