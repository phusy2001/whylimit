// Small helpers shared by the analyzer modules.
import type { Usage } from '../types';
const CHARS_PER_TOKEN = 3.5;         // rough, for tool output sizes
const IMAGE_CHARS = 5000;            // rough size of an image result
/** Adds v to map[k], starting from 0. */
const add = (map: Record<string, number>, k: string, v: number) => { map[k] = (map[k] || 0) + v; };
/** Tokens in the context of one reply. */
const ctxOf = (u: Usage) => (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
/** Local 'YYYY-MM-DD'. */
const day = (t: number) => new Date(t).toLocaleDateString('sv');
/** Local 'YYYY-MM-DD HH' bucket for the 24-hour chart. */
const hourKey = (t: number) => { const d = new Date(t); return `${d.toLocaleDateString('sv')} ${String(d.getHours()).padStart(2, '0')}`; };

export { CHARS_PER_TOKEN, IMAGE_CHARS, add, ctxOf, day, hourKey };
