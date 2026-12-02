// Renders the panel on the demo history and saves PNGs for the README (docs/screenshots/).
// Uses headless Google Chrome / Chromium (CHROME_PATH to point at it), so it also works without VS Code.
//   npm run screenshots
// The panel is the real page from src/render.ts; only VS Code's theme colours are supplied here.

import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { buildDemo, DEMO_WORKSPACE, DEMO_PROJECT } from './demo-data';
const root = path.resolve(__dirname, '..');
const home = path.join(root, 'build', 'demo-home');
const work = path.join(root, 'build', 'screenshots');
const out = path.join(root, 'docs', 'screenshots');

buildDemo(home);
process.env.HOME = home; process.env.USERPROFILE = home; // before the modules below read their paths
const engine = require('../src/engine') as typeof import('../src/engine');
const I = require('../src/i18n') as typeof import('../src/i18n');
const { html } = require('../src/render') as typeof import('../src/render');

const THEMES = {
  dark: { bg: '#1e1e1e', vars: { foreground: '#cccccc', descriptionForeground: '#9d9d9d', 'panel-border': '#80808059', 'button-background': '#0e639c', 'button-foreground': '#ffffff', 'button-secondaryBackground': '#3a3d41', 'button-secondaryForeground': '#ffffff', 'charts-blue': '#3794ff', 'charts-green': '#89d185', 'charts-orange': '#d18616', 'charts-red': '#f14c4c', 'charts-yellow': '#cca700', 'editorWarning-foreground': '#cca700', focusBorder: '#007fd4', 'textBlockQuote-background': '#2b2b2b', 'textCodeBlock-background': '#2d2d2d', 'textLink-foreground': '#3794ff', 'toolbar-hoverBackground': '#5a5d5e50' } },
  light: { bg: '#ffffff', vars: { foreground: '#3b3b3b', descriptionForeground: '#6e6e6e', 'panel-border': '#80808059', 'button-background': '#007acc', 'button-foreground': '#ffffff', 'button-secondaryBackground': '#e5e5e5', 'button-secondaryForeground': '#3b3b3b', 'charts-blue': '#1a85ff', 'charts-green': '#388a34', 'charts-orange': '#d18616', 'charts-red': '#e51400', 'charts-yellow': '#bf8803', 'editorWarning-foreground': '#bf8803', focusBorder: '#0090f1', 'textBlockQuote-background': '#f2f2f2', 'textCodeBlock-background': '#f0f0f0', 'textLink-foreground': '#006ab1', 'toolbar-hoverBackground': '#b8b8b850' } },
} as const;
const SHOTS: { name: string; tab: string; theme: keyof typeof THEMES; height: number }[] = [
  { name: 'overview', tab: 'overview', theme: 'dark', height: 1500 },
  { name: 'overview-light', tab: 'overview', theme: 'light', height: 1500 },
  { name: 'culprits', tab: 'culprits', theme: 'dark', height: 1300 },
  { name: 'sessions', tab: 'sessions', theme: 'dark', height: 1100 },
  { name: 'progress', tab: 'progress', theme: 'dark', height: 900 },
];

const conf = { workspace: DEMO_WORKSPACE, projectName: DEMO_PROJECT, scope: 'all' as const, days: 7, extraDirs: [], warnK: 0, alertK: 0, routineSkills: ['commit'] };
const res = engine.compute(conf, { applied: [], dismissed: [], calib: [] });
const data = { ...res, state: { ...res.state, guard: { installed: false, count: 0 }, session: null } };
const panel = html({ ...data, t: I.en, scope: res.scope } as Parameters<typeof html>[0]);

const chrome = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe']
  .find((p) => p && fs.existsSync(p));
if (!chrome) { console.error('Chrome or Chromium not found; set CHROME_PATH.'); process.exit(2); }

fs.mkdirSync(work, { recursive: true });
fs.mkdirSync(out, { recursive: true });
for (const s of SHOTS) {
  const th = THEMES[s.theme];
  const vars = Object.entries(th.vars).map(([k, v]) => `--vscode-${k}:${v}`).join(';');
  const theme = `<style>:root{${vars};--vscode-font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;--vscode-editor-font-family:Menlo,Consolas,monospace}body{background:${th.bg};font-size:13px;margin:0}</style>`
    + `<script>window.acquireVsCodeApi=()=>({getState:()=>({tab:${JSON.stringify(s.tab)}}),setState(){},postMessage(){}});</script>`;
  const file = path.join(work, `${s.name}.html`);
  fs.writeFileSync(file, panel.replace('<head>', '<head>' + theme));
  const png = path.join(out, `${s.name}.png`);
  // First pass: let the page write its own height into <title>, so the picture is exactly as tall as the content.
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('</body>', '<script>document.title=String(document.documentElement.scrollHeight)</script></body>'));
  const dom = spawnSync(chrome, ['--headless=new', '--disable-gpu', '--window-size=980,1000', '--virtual-time-budget=2000', '--dump-dom', 'file://' + file], { encoding: 'utf8' });
  const height = Number(/<title>(\d+)<\/title>/.exec(dom.stdout || '')?.[1]) || s.height;
  const r = spawnSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', `--window-size=980,${height + 16}`, `--screenshot=${png}`, '--virtual-time-budget=2000', 'file://' + file], { stdio: 'ignore' });
  console.log(r.status === 0 && fs.existsSync(png) ? `✔ ${png}` : `✖ ${s.name} (Chrome exit ${r.status})`);
}
