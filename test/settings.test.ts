// settings.json handling: the reminder hook is added and removed without touching other hooks.
import { setup } from './fixtures';
import * as fs from 'fs';
import * as path from 'path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const home = setup();
const S = require('../src/settings') as typeof import('../src/settings');

const file = path.join(home, '.claude', 'settings.json');
const guard = { type: 'command', command: '"/usr/bin/node" "/x/whylimit/dist/hooks/bash-guard.js"' };

test('withGuard adds the guard and keeps other hooks', () => {
  const s = { hooks: { PostToolUse: [{ matcher: 'Edit', hooks: [{ type: 'command', command: 'fmt' }] }] }, other: 1 };
  S.withGuard(s, true, '/usr/bin/node', '/x/whylimit/dist/hooks/bash-guard.js');
  assert.equal(s.hooks.PostToolUse.length, 2);
  assert.ok(S.isGuard(s.hooks.PostToolUse[1].hooks[0]));
  assert.equal(s.other, 1);
});

test('withGuard replaces an old guard instead of duplicating it', () => {
  const s = { hooks: { PostToolUse: [{ matcher: 'Bash', hooks: [guard] }] } };
  S.withGuard(s, true, '/n', '/y/whylimit/bash-guard.js');
  assert.equal(s.hooks.PostToolUse.length, 1);
  assert.ok(s.hooks.PostToolUse[0].hooks[0].command.includes('/y/whylimit'));
});

test('withGuard off removes the guard and empty containers', () => {
  const s = { hooks: { PostToolUse: [{ matcher: 'Bash', hooks: [guard] }] }, keep: true };
  S.withGuard(s, false);
  assert.deepEqual(s, { keep: true });
});

test('write keeps a backup and read round-trips; guardInstalled reflects the file', () => {
  assert.deepEqual(S.readSettings(), {});
  assert.equal(S.guardInstalled(), false);
  S.writeSettings({ hooks: { PostToolUse: [{ matcher: 'Bash', hooks: [guard] }] } });
  assert.equal(S.guardInstalled(), true);
  S.writeSettings({ a: 1 });
  assert.ok(fs.readdirSync(path.dirname(file)).some((f) => f.startsWith('settings.json.bak-whylimit-')));
  assert.equal(S.guardInstalled(), false);
});

test('readSettings throws on invalid JSON so callers can refuse to overwrite', () => {
  fs.writeFileSync(file, '{ nope');
  assert.throws(() => S.readSettings());
});
