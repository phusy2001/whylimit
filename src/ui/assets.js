'use strict';
// The panel's stylesheet and browser script, as strings for the webview page.
// Plain Node reads the files next to this module; the esbuild bundle (scripts/build.js) replaces
// this module with the same two strings inlined, so the published extension needs no extra files.
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, name), 'utf8');

module.exports = { CSS: read('page.css'), CLIENT_JS: read('client.js') };
