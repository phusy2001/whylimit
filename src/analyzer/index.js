'use strict';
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
const { DAY } = require('../constants');
const { FALLBACK, priceOf, parts } = require('./pricing');
const { setContextLimits, setLearnedLimits, limitsFor, learnCompactPoints, SOFT_CTX } = require('./limits');
const { ROUTINE_SKILLS } = require('./classify');
const { CHARS_PER_TOKEN } = require('./util');
const { cmdKey } = require('./tools');
const { forEachLine } = require('./parse');
const { setDataRoots, setProjectAlias, projectFiles } = require('./roots');
const { analyze } = require('./analyze');
const { currentContext, currentContexts, handoffFacts } = require('./session');

module.exports = { analyze, projectFiles, forEachLine, currentContext, currentContexts, handoffFacts, setContextLimits, setLearnedLimits, limitsFor, learnCompactPoints, priceOf, parts, setDataRoots, setProjectAlias, cmdKey, FALLBACK, SOFT_CTX, DAY, ROUTINE_SKILLS, CHARS_PER_TOKEN };
