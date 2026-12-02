'use strict';
// Vietnamese and English must stay in step: same keys at every level, same kind of value.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { vi, en } = require('../src/i18n');

const kind = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);

/** Every key path in `a` that `b` lacks or holds as a different kind of value. */
function diff(a, b, prefix = '') {
  const out = [];
  for (const k of Object.keys(a)) {
    const p = prefix + k;
    if (!(k in b)) { out.push(`${p} (missing)`); continue; }
    if (kind(a[k]) !== kind(b[k])) { out.push(`${p} (${kind(a[k])} vs ${kind(b[k])})`); continue; }
    if (kind(a[k]) === 'object') out.push(...diff(a[k], b[k], p + '.'));
  }
  return out;
}

test('every Vietnamese key exists in English, with the same kind of value', () => {
  assert.deepEqual(diff(vi, en), []);
});

test('every English key exists in Vietnamese, with the same kind of value', () => {
  assert.deepEqual(diff(en, vi), []);
});

test('get() picks the language and falls back to Vietnamese', () => {
  const I = require('../src/i18n');
  assert.equal(I.get('en'), en);
  assert.equal(I.get('vi'), vi);
  assert.equal(I.get('xx'), vi);
});
