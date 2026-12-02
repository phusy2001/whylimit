'use strict';
// Background thread for engine.js: analysis never blocks VS Code's extension host.
// Messages are { id, fn, args } and are answered with { id, result } or { id, error }.
// The thread keeps engine.js loaded, so the per-file transcript cache survives between calls.
const { parentPort } = require('worker_threads');
const engine = require('./engine');

// Memory: reading a large history leaves a lot of short-lived garbage that V8 keeps around
// (hundreds of MB) although the cache itself is ~20 MB. After a heavy call, once the thread has
// been idle for a moment, run a full garbage collection so that memory goes back to the system.
let gc = null;
try { require('v8').setFlagsFromString('--expose-gc'); gc = require('vm').runInNewContext('gc'); } catch { /* not available: V8 frees it on its own, later */ }
const HEAVY_MS = 300; const IDLE_MS = 2000;
let gcTimer = null;
function collectSoon() {
  if (!gc) return;
  clearTimeout(gcTimer);
  gcTimer = setTimeout(() => {
    gcTimer = null;
    // 'last-resort' also shrinks the heap, so the memory really goes back to the system.
    try { gc({ type: 'major', execution: 'sync', flavor: 'last-resort' }); } catch { try { gc(); } catch { /* ignore */ } }
  }, IDLE_MS);
}

parentPort.on('message', ({ id, fn, args }) => {
  let result; let error = null;
  const start = Date.now();
  try {
    if (typeof engine[fn] !== 'function') throw new Error(`Unknown engine function: ${fn}`);
    result = engine[fn](...(args || []));
  } catch (e) { error = String((e && e.stack) || e); }
  parentPort.postMessage({ id, result, error });
  if (Date.now() - start >= HEAVY_MS) collectSoon();
  else if (gcTimer) collectSoon(); // keep waiting until the thread is really idle
});
