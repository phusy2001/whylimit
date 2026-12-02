#!/usr/bin/env node
'use strict';
// Bundles the extension with esbuild into dist/:
//   dist/extension.js        entry (package.json "main"); `vscode` stays external
//   dist/worker.js           analysis thread, started by extension.js from the same folder
//   dist/hooks/bash-guard.js Claude Code hook, run by plain `node`
// The panel's CSS and browser script (src/ui/) are inlined into the bundle.
//   npm run build            development build (readable)
//   npm run watch            rebuild on change
//   node scripts/build.js --minify   what `vscode:prepublish` uses
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');
const watch = process.argv.includes('--watch');
const minify = process.argv.includes('--minify');

/** Replaces src/ui/assets.js with the stylesheet and script inlined as strings. */
const inlineAssets = {
  name: 'inline-assets',
  setup(build) {
    build.onLoad({ filter: /[\\/]ui[\\/]assets\.(js|ts)$/ }, (args) => {
      const dir = path.dirname(args.path);
      const read = (f) => JSON.stringify(fs.readFileSync(path.join(dir, f), 'utf8'));
      return {
        contents: `module.exports = { CSS: ${read('page.css')}, CLIENT_JS: ${read('client.js')} };`,
        loader: 'js',
        watchFiles: [path.join(dir, 'page.css'), path.join(dir, 'client.js')],
      };
    });
  },
};

/** .ts when the file has been converted, .js otherwise. @param {string} base */
const entry = (base) => (fs.existsSync(path.join(root, base + '.ts')) ? base + '.ts' : base + '.js');

/** @type {import('esbuild').BuildOptions} */
const options = {
  entryPoints: { extension: entry('src/extension'), worker: entry('src/worker'), 'hooks/bash-guard': entry('src/hooks/bash-guard') },
  outdir: path.join(root, 'dist'),
  absWorkingDir: root,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18', // VS Code 1.85 runs Node 18
  external: ['vscode'],
  sourcemap: !minify, // the .vsix ships without maps
  minify,
  legalComments: 'none',
  logLevel: 'info',
  plugins: [inlineAssets],
};

(async () => {
  fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true });
  if (watch) { const ctx = await esbuild.context(options); await ctx.watch(); console.log('watching…'); } else await esbuild.build(options);
})().catch(() => process.exit(1));
