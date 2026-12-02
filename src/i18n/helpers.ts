// Formatting helpers shared by all the language files.
const n0 = (x: number) => Math.round(x);
// "210k–306k" or "~224k" when every auto-compaction happened at about the same length.
const kRange = (l: { minK?: number; maxK?: number; fullK?: number }) => (l.minK && l.maxK && l.maxK - l.minK >= 10 ? `${l.minK}k–${l.maxK}k` : `~${l.fullK}k`);
const k1 = (x: number) => (x >= 10000 ? `${n0(x / 1000)}k` : x >= 1000 ? `${(x / 1000).toFixed(1)}k` : `${n0(x)}`);
const short = (p: string) => String(p).split(/[\\/]/).slice(-2).join('/');
const VI_WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const EN_WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const JA_WD = ['日', '月', '火', '水', '木', '金', '土'];
const ZH_WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const ES_WD = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
/** "T4 03:59" — weekday and time of a reset. */
const wdhm = (t: number, wd: string[], loc: string) => `${wd[new Date(t).getDay()]} ${new Date(t).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' })}`;
const hm = (t: number, loc: string) => new Date(t).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
/** "(a, b, c)" with the top skills actually found in the data, or "". */
const exSkills = (r: { bySkill?: { skill: string }[]; simple?: number; }, shortWord: string) => { const x = [...(r.bySkill || []).slice(0, 3).map((b) => b.skill), ...((r.simple || 0) > 0 ? [shortWord] : [])]; return x.length ? ` (${x.join(', ')})` : ''; };
/** What the new session should check first; only mention git when the session had a branch. */
const reviewHint = (f: { branch?: string; edited: unknown[] }, git: string, files: string) => [f.branch && git, f.edited.length && files].filter(Boolean).join(', ');
/** "Opus" / "Opus/Fable", or the fallback wording when the data names no model. */
const nm = (x: string | string[] | null | undefined, dflt: string) => (Array.isArray(x) ? (x.length ? x.join('/') : '') : x) || dflt;
/** Time left until t, e.g. "2 giờ 10 phút" / "2 h 10 min". */
const left = (t: number, h: string, m: string) => { const mins = Math.max(0, Math.round((t - Date.now()) / 60000)); const H = Math.floor(mins / 60); return H ? `${H} ${h} ${mins % 60} ${m}` : `${mins} ${m}`; };

/** Percent for the format messages; up to three model ids, comma separated, then `more(n)` for the n left out ("and 2 more", in the language's words). */
const pc = (v: number) => Math.round(v * 100);
const SHOWN = 3;
const models = (m: string[], more: (n: number) => string) => m.slice(0, SHOWN).join(', ') + (m.length > SHOWN ? more(m.length - SHOWN) : '');

export { pc, models, n0, kRange, k1, short, VI_WD, EN_WD, JA_WD, ZH_WD, ES_WD, wdhm, hm, exSkills, reviewHint, nm, left };
