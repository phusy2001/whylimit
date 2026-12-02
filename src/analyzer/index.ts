// Data layer: parses Claude Code transcripts and attributes usage.
// Cost unit: API-price equivalent in dollars, from Claude Code's own price table
// (claude-state.js). Without that table, fixed fallback prices keep the same scale.
//
//   util.js         small shared helpers
//   pricing.js      prices, cost split per request, expensive vs. lighter models
//   limits.js       conversation-length thresholds, learning the auto-compaction point
//   classify.js     routine (simple, repetitive) work
//   tools.js        names tool calls (driver ids, command keys)
//   baseline.js     breakdown of the first request
//   parse.js        transcript reader with a per-file cache
//   roots.js        where transcripts live, which belong to a project
//   requests.js     bottom-up: price every request
//   attribution.js  top-down: who put the context there
//   analyze.js      puts it together
//   session.js      live view: current conversation size, hand-off facts

import { DAY } from '../constants';
import { FALLBACK, priceOf, parts } from './pricing';
import { setContextLimits, setLearnedLimits, limitsFor, learnCompactPoints, SOFT_CTX } from './limits';
import { ROUTINE_SKILLS } from './classify';
import { CHARS_PER_TOKEN } from './util';
import { cmdKey } from './tools';
import { forEachLine } from './parse';
import { setDataRoots, setProjectAlias, projectFiles } from './roots';
import { analyze } from './analyze';
import { currentContext, currentContexts, handoffFacts } from './session';
export { analyze, projectFiles, forEachLine, currentContext, currentContexts, handoffFacts, setContextLimits, setLearnedLimits, limitsFor, learnCompactPoints, priceOf, parts, setDataRoots, setProjectAlias, cmdKey, FALLBACK, SOFT_CTX, DAY, ROUTINE_SKILLS, CHARS_PER_TOKEN };
