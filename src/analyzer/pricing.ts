// Prices (Claude Code's own table, with fixed fallbacks), cost split per request, and which
// models count as "expensive" - judged by price, so there are no model names to maintain.

// Fallback $ per million tokens (Sonnet-like), times a per-family multiplier.
import { readClaudeState } from '../claude-state';
import type { CostState, ModelPrice, Price, TokenSplit, Usage } from '../types';
const FALLBACK = { in: 3, cw5: 3.75, cw1h: 6, cr: 0.3, out: 15 };
const FALLBACK_MULT: Record<string, number> = { haiku: 1 / 3, sonnet: 1, opus: 5 / 3, fable: 5 / 3 };
const FAMILIES = Object.keys(FALLBACK_MULT);
let priceStamp: number | null = null;
// Model id -> scale of the fallback ratios, solved from Claude Code's own cost-state (see setDerived). `derivedKey` says when it changed.
let derived: Map<string, number> = new Map();
let derivedKey = '';
let derivedGen = 0, priceGen = 0;
const priceCache: Map<string, ModelPrice> = new Map();
/**
 * Per-token prices {in, cw5, cw1h, cr, out, source} for a model id.
 *
 */
function priceOf(model: string | null | undefined): ModelPrice {
  const S = readClaudeState();
  if (S.stamp !== priceStamp || priceGen !== derivedGen) { priceStamp = S.stamp; priceGen = derivedGen; priceCache.clear(); }
  const key = model || '';
  const hit = priceCache.get(key);
  if (hit) return hit;
  const m = key.toLowerCase();
  const ids = Object.keys(S.prices);
  // exact id → same id without/with a date suffix → newest entry of the same family
  let id = ids.find((k) => k === m) || ids.find((k) => m.startsWith(k + '-') || k.startsWith(m + '-'));
  const fam = FAMILIES.find((f) => m.includes(f));
  if (!id && fam) id = ids.filter((k) => k.includes(fam)).sort().pop();
  let p: ModelPrice;
  if (id) p = { ...S.prices[id], source: 'table' };
  else {
    // Not in the table: keep the fallback's ratios between token types and use the scale Claude Code's own
    // cost-state implies for this exact model; with no such record, the family's fixed multiplier.
    const dk = derived.get(m);
    const k = (dk ?? ((fam ? FALLBACK_MULT[fam] : 0) || 1)) / 1e6;
    p = { in: FALLBACK.in * k, cw5: FALLBACK.cw5 * k, cw1h: FALLBACK.cw1h * k, cr: FALLBACK.cr * k, out: FALLBACK.out * k, source: dk == null ? 'fallback' : 'derived' };
  }
  priceCache.set(key, p);
  return p;
}

/** Tokens of one model in a cost-state weighted by the fallback's ratios, in $ at scale 1 (price-independent "size"). */
const weigh = (t: TokenSplit) => (t.in * FALLBACK.in + t.out * FALLBACK.out + t.cr * FALLBACK.cr + t.cw5 * FALLBACK.cw5 + t.cw1h * FALLBACK.cw1h) / 1e6;
/** What Claude Code charges for one web search; its costUSD includes that fee, which has nothing to do with tokens. */
const WEB_SEARCH_USD = 0.01;
/** The cost of a cost-state model row without the web-search fee: the part its tokens explain. */
const tokenCost = (u: { cost: number; web?: number }) => Math.max(0, u.cost - (u.web || 0) * WEB_SEARCH_USD);
/** The same tokens with every cache write counted as 5-minute (what a cost-state row without the split can be compared with). */
const collapse = (t: TokenSplit): TokenSplit => ({ ...t, cw5: t.cw5 + t.cw1h, cw1h: 0 });
/** One reply's tokens split the way a price is. */
const splitOf = (u: Usage): TokenSplit => {
  const cwAll = u.cache_creation_input_tokens || 0;
  const cw1h = Math.min(cwAll, (u.cache_creation && u.cache_creation.ephemeral_1h_input_tokens) || 0);
  return { in: u.input_tokens || 0, out: u.output_tokens || 0, cr: u.cache_read_input_tokens || 0, cw5: cwAll - cw1h, cw1h };
};

/**
 * Registers the prices Claude Code's cost-state implies for models the table lacks: one scale per model,
 * the median over sessions of costUSD / weighted tokens. Called once per analysis BEFORE any request is priced,
 * and the median ignores order, so a cost never depends on which transcript was read first.
 */
function setDerived(states: CostState[]) {
  // A row without the 5-minute/1-hour split puts every cache write at the 5-minute price, so it over-states the scale
  // when some were 1-hour: such rows are used only for a model that has no row with the split.
  const split: Record<string, number[]> = {}, flat: Record<string, number[]> = {};
  for (const st of states) {
    for (const [model, u] of Object.entries(st.models)) {
      const w = weigh(u), c = tokenCost(u);
      if (c > 0 && w > 0) ((u.noSplit ? flat : split)[model.toLowerCase()] ||= []).push(c / w);
    }
  }
  const samples: Record<string, number[]> = {};
  for (const m of new Set([...Object.keys(split), ...Object.keys(flat)])) samples[m] = split[m] || flat[m];
  const next = new Map<string, number>();
  for (const [m, a] of Object.entries(samples)) {
    a.sort((x, y) => x - y);
    next.set(m, a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2);
  }
  const key = [...next].sort((x, y) => (x[0] < y[0] ? -1 : 1)).join(';');
  if (key === derivedKey) return;
  derived = next; derivedKey = key; derivedGen++;
}

const family = (m: string | null | undefined) => { m = (m || '').toLowerCase(); return FAMILIES.find((k) => m.includes(k)) || m || 'unknown'; };

const BIG_RATIO = 1.5;        // "expensive" = output price at least this many times the lighter reference model's
const SMALL_SHARE = 0.4;      // a model line priced below 40% of the median line is "small" (e.g. Haiku) and never the reference
/** "claude-sonnet-5-5" -> "Sonnet"; the label shown to the user, derived from the id. */
const modelLabel = (id: string | null | undefined) => { const w = String(id || '').replace(/^claude-/, '').match(/[a-z]+/i); return w ? w[0][0].toUpperCase() + w[0].slice(1).toLowerCase() : String(id || ''); };
const newer = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
interface Tiers {
  ref: { id: string; label: string; price: ModelPrice } | null;
  isBig: (model: string | null | undefined) => boolean;
}
let tierStamp: number | null = null;
let tierVal: Tiers | null = null;
/** { ref: {id, label, price} | null, isBig(model) } from the price table (the built-in family prices when there is none). */
function tiers(): Tiers {
  const S = readClaudeState();
  if (tierVal && S.stamp === tierStamp) return tierVal;
  // One price per model line (Sonnet, Opus…): its newest version in the table.
  const lines: Record<string, string> = {};
  for (const id of Object.keys(S.prices).length ? Object.keys(S.prices) : FAMILIES) {
    const k = modelLabel(id);
    if (!lines[k] || newer(id, lines[k]) > 0) lines[k] = id;
  }
  const cand = Object.values(lines).map((id) => ({ id, price: priceOf(id) })).filter((x) => x.price.out > 0).sort((a, b) => a.price.out - b.price.out);
  const median = cand.length ? cand[Math.floor(cand.length / 2)].price.out : 0;
  const ref = cand.find((x) => x.price.out >= SMALL_SHARE * median) || null;
  tierStamp = S.stamp;
  tierVal = { ref: ref && { id: ref.id, label: modelLabel(ref.id), price: ref.price }, isBig: (model) => !!ref && priceOf(model).out >= BIG_RATIO * ref.price.out - 1e-12 };
  return tierVal;
}

/**
 * Cost of one request split by token type. Cache writes are priced by their real lifetime
 * (5-minute vs 1-hour, from usage.cache_creation); thinking is the part of output spent reasoning.
 * cwRate = average price of one cache-written token in this request (used by the top-down view).
 */
function parts(u: Usage, P: Price) {
  const cwAll = u.cache_creation_input_tokens || 0;
  const cw1h = Math.min(cwAll, (u.cache_creation && u.cache_creation.ephemeral_1h_input_tokens) || 0);
  const cw = (cwAll - cw1h) * P.cw5 + cw1h * P.cw1h;
  const out = u.output_tokens || 0;
  const think = Math.min(out, (u.output_tokens_details && u.output_tokens_details.thinking_tokens) || 0);
  return {
    in: (u.input_tokens || 0) * P.in, cw, cr: (u.cache_read_input_tokens || 0) * P.cr, out: out * P.out,
    think: think * P.out, cwRate: cwAll ? cw / cwAll : P.cw5,
  };
}

export { FALLBACK, priceOf, parts, family, modelLabel, tiers, setDerived, weigh, splitOf, collapse, tokenCost, WEB_SEARCH_USD };
