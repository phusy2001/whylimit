'use strict';
// Small helpers shared by the analyzer modules.
const CHARS_PER_TOKEN = 3.5;         // rough, for tool output sizes
const IMAGE_CHARS = 5000;            // rough size of an image result
const add = (map, k, v) => { map[k] = (map[k] || 0) + v; };
const ctxOf = (u) => (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
const day = (t) => new Date(t).toLocaleDateString('sv');
/** Local 'YYYY-MM-DD HH' bucket for the 24-hour chart. */
const hourKey = (t) => { const d = new Date(t); return `${d.toLocaleDateString('sv')} ${String(d.getHours()).padStart(2, '0')}`; };

module.exports = { CHARS_PER_TOKEN, IMAGE_CHARS, add, ctxOf, day, hourKey };
