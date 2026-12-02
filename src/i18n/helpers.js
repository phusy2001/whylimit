'use strict';
// Formatting helpers shared by the Vietnamese and English texts.
const n0 = (x) => Math.round(x);
// "210k–306k" or "~224k" when every auto-compaction happened at about the same length.
const kRange = (l) => (l.minK && l.maxK && l.maxK - l.minK >= 10 ? `${l.minK}k–${l.maxK}k` : `~${l.fullK}k`);
const k1 = (x) => (x >= 10000 ? `${n0(x / 1000)}k` : x >= 1000 ? `${(x / 1000).toFixed(1)}k` : `${n0(x)}`);
const short = (p) => String(p).split('/').slice(-2).join('/');
const VI_WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const EN_WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** "T4 03:59" — weekday and time of a reset. */
const wdhm = (t, wd, loc) => `${wd[new Date(t).getDay()]} ${new Date(t).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' })}`;
const hm = (t, loc) => new Date(t).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
/** Time left until t, e.g. "2 giờ 10 phút" / "2 h 10 min". */
/** "(a, b, c)" with the top skills actually found in the data, or "". */
const exSkills = (r, shortWord) => { const x = [...(r.bySkill || []).slice(0, 3).map((b) => b.skill), ...(r.simple > 0 ? [shortWord] : [])]; return x.length ? ` (${x.join(', ')})` : ''; };
/** What the new session should check first; only mention git when the session had a branch. */
const reviewHint = (f, git, files) => [f.branch && git, f.edited.length && files].filter(Boolean).join(', ');
/** "Opus" / "Opus/Fable", or the fallback wording when the data names no model. */
const nm = (x, dflt) => (Array.isArray(x) ? (x.length ? x.join('/') : '') : x) || dflt;
const left = (t, h, m) => { const mins = Math.max(0, Math.round((t - Date.now()) / 60000)); const H = Math.floor(mins / 60); return H ? `${H} ${h} ${mins % 60} ${m}` : `${mins} ${m}`; };

module.exports = { n0, kRange, k1, short, VI_WD, EN_WD, wdhm, hm, exSkills, reviewHint, nm, left };
