// Background thread for engine.ts: analysis never blocks VS Code's extension host.
// Messages are { id, fn, args } and are answered with { id, result } or { id, error }.
// The thread keeps engine.ts loaded, so the per-file transcript cache survives between calls.

// Memory: reading a large history leaves a lot of short-lived garbage that V8 keeps around
// (hundreds of MB) although the cache itself is ~20 MB. After a heavy call, once the thread has
// been idle for a moment, run a full garbage collection so that memory goes back to the system.
import { parentPort } from 'worker_threads';
import * as engine from './engine';
import type { WorkerRequest } from './types';
let gc: ((o?: object) => void)| null = null;
try { require('v8').setFlagsFromString('--expose-gc'); gc = require('vm').runInNewContext('gc'); } catch { /* not available: V8 frees it on its own, later */ }
const HEAVY_MS = 300; const IDLE_MS = 2000;
let gcTimer: ReturnType<typeof setTimeout> | null = null;
function collectSoon() {
  if (!gc) return;
  if (gcTimer) clearTimeout(gcTimer);
  gcTimer = setTimeout(() => {
    gcTimer = null;
    // 'last-resort' also shrinks the heap, so the memory really goes back to the system.
    try { gc({ type: 'major', execution: 'sync', flavor: 'last-resort' }); } catch { try { gc(); } catch { /* ignore */ } }
  }, IDLE_MS);
}

const api: Record<string, (...a: any[]) => any> = (engine as any);

const port = parentPort;
if (!port) throw new Error('worker.ts must run in a worker thread');

port.on('message', ( { id, fn, args }: WorkerRequest) => {
  let result; let error = null;
  const start = Date.now();
  try {
    if (typeof api[fn] !== 'function') throw new Error(`Unknown engine function: ${fn}`);
    result = api[fn](...(args || []));
  } catch (e) { error = String((e && (e as Error).stack) || e); }
  port.postMessage({ id, result, error });
  if (Date.now() - start >= HEAVY_MS) collectSoon();
  else if (gcTimer) collectSoon(); // keep waiting until the thread is really idle
});
