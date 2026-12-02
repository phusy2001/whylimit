'use strict';
// Where transcripts live (this machine, plus copies of other machines' folders) and which belong to a project.
const fs = require('fs');
const path = require('path');

function walk(dir, out) {
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.jsonl')) out.push(p);
  }
}

// local = this machine's ~/.claude/projects. extra = copies of other machines' projects folders
// (whylimit.extraDirs). Extra roots count toward usage and quota but never drive the status bar.
const LOCAL_ROOT = require('../paths').PROJECTS_DIR;
let roots = { local: LOCAL_ROOT, extra: [] };
let projectAlias = '';
/** @param {{ local?: string, extra?: string[] }} [o] */
function setDataRoots({ local, extra } = {}) { roots = { local: local || LOCAL_ROOT, extra: (extra || []).filter(Boolean) }; }
/** Another machine stores the project under its own path; match it by the trailing folder name. */
function setProjectAlias(name) { projectAlias = name ? '-' + String(name).replace(/[^a-zA-Z0-9]/g, '-') : ''; }
function projectFiles(projectFilter, { localOnly = false } = {}) {
  const files = [];
  const scan = (root, match) => {
    let dirs = []; try { dirs = fs.readdirSync(root); } catch { /* none */ }
    for (const d of dirs) if (match(d)) walk(path.join(root, d), files);
  };
  scan(roots.local, (d) => !projectFilter || d.includes(projectFilter));
  if (!localOnly) {
    for (const r of roots.extra) scan(r, (d) => !projectFilter || d === projectFilter || (!!projectAlias && d.endsWith(projectAlias)));
  }
  return files;
}

/** Project folder name of a transcript (first folder under its data root). */
function projectOf(f) {
  for (const root of [roots.local, ...roots.extra]) {
    if (f.startsWith(root + path.sep)) return f.slice(root.length + 1).split(path.sep)[0];
  }
  return path.basename(path.dirname(f));
}

module.exports = { setDataRoots, setProjectAlias, projectFiles, projectOf };
