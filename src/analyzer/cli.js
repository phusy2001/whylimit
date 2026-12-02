#!/usr/bin/env node
'use strict';
// Debug helper: node src/analyzer/cli.js [days] [projectFilter]  prints the analysis as JSON.
const { analyze } = require('./index');

const days = Number(process.argv[2]) || 7;
const R = analyze({ days, projectFilter: process.argv[3] || '' });
for (const s of Object.values(R.sessionInfo)) delete s.points;
console.log(JSON.stringify(R, null, 1));
