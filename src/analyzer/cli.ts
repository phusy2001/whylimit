#!/usr/bin/env node
import { analyze } from './index';
// Debug helper: npx tsx src/analyzer/cli.ts [days] [projectFilter]  prints the analysis as JSON.

const days = Number(process.argv[2]) || 7;
const R = analyze({ days, projectFilter: process.argv[3] || '' });
for (const s of Object.values(R.sessionInfo)) delete (s as { points?: number[] }).points;
console.log(JSON.stringify(R, null, 1));
