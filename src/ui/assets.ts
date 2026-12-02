// The panel's stylesheet and browser script, as strings for the webview page.
// Plain Node reads the files next to this module; the esbuild bundle (scripts/build.js) replaces
// this module with the same two strings inlined, so the published extension needs no extra files.

import * as fs from 'fs';
import * as path from 'path';
const read = (name: string) => fs.readFileSync(path.join(__dirname, name), 'utf8');

export const CSS = read('page.css');
export const CLIENT_JS = read('client.js');
