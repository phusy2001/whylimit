// Copies a fixture folder from test/fixtures/<version>/ into a home folder, with every timestamp moved to the
// present (the newest one 30 minutes old), so the data looks recent to WhyLimit. Shared by the fixture tests and
// the integration run (test/integration/run.ts), which uses it as the home of the VS Code instance in CI.

import * as fs from 'fs';
import * as path from 'path';

const FIXTURES = path.join(__dirname, 'fixtures');

/** Fixture folder names, sorted (oldest Claude Code version first when names are versions). */
function fixtureVersions(): string[] {
  return fs.readdirSync(FIXTURES, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

function jsonlFiles(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) jsonlFiles(p, out); else if (e.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
}

let stamp = Date.now() + 1e6; // every copy gets its own modification time, so the parser's per-file cache never serves an older folder's data
/** Replaces home's ~/.claude/projects and ~/.claude.json with the fixture folder's, timestamps moved to the present. */
function installFixture(home: string, folder: string, now = Date.now()) {
  const projectsDir = path.join(home, '.claude', 'projects');
  fs.rmSync(projectsDir, { recursive: true, force: true });
  fs.rmSync(path.join(home, '.claude', 'whylimit'), { recursive: true, force: true });
  fs.mkdirSync(projectsDir, { recursive: true });
  const src = path.join(FIXTURES, folder);
  const files = jsonlFiles(path.join(src, 'projects'));
  const recs = files.map((f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
  let newest = 0;
  for (const r of recs.flat()) if (typeof r.timestamp === 'string') newest = Math.max(newest, Date.parse(r.timestamp));
  const delta = now - 30 * 60e3 - newest;
  files.forEach((f, i) => {
    for (const r of recs[i]) if (typeof r.timestamp === 'string') r.timestamp = new Date(Date.parse(r.timestamp) + delta).toISOString();
    const dest = path.join(projectsDir, path.relative(path.join(src, 'projects'), f));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, recs[i].map((r) => JSON.stringify(r)).join('\n') + '\n');
    stamp += 1000; fs.utimesSync(dest, new Date(stamp), new Date(stamp));
  });
  const cj = JSON.parse(fs.readFileSync(path.join(src, 'claude.json'), 'utf8'));
  const u = cj.cachedUsageUtilization;
  if (u) {
    u.fetchedAtMs += delta;
    for (const w of Object.values<any>(u.utilization || {})) if (w && w.resets_at) w.resets_at = new Date(Date.parse(w.resets_at) + delta).toISOString();
  }
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify(cj, null, 1 + (stamp % 3))); // size differs from any earlier copy
}

export { FIXTURES, fixtureVersions, installFixture };
