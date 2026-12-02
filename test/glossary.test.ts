// docs/i18n-glossary.md is the source of truth for recurring terms. This test parses it and checks that
//  - the table format is intact (and the parser rejects malformed tables),
//  - there is one glossary column per language in LANGS (adding a language without updating the glossary fails),
//  - terms marked "keep in English" survive unchanged wherever en.ts uses them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const { en, LANGS } = require('../src/i18n') as typeof import('../src/i18n');

export interface Table { header: string[]; rows: string[][]; line: number }

const cells = (line: string): string[] => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim().replace(/`/g, ''));
const isSeparator = (line: string) => /^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$|^\s*\|\s*:?-{3,}:?\s*\|\s*$/.test(line);

/** Every markdown table in `md`. Throws on a row whose cell count differs from its header. */
export function parseTables(md: string): Table[] {
  const lines = md.split(/\r?\n/);
  const out: Table[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim().startsWith('|') || !lines[i + 1] || !isSeparator(lines[i + 1])) continue;
    const header = cells(lines[i]);
    const t: Table = { header, rows: [], line: i + 1 };
    let j = i + 2;
    for (; j < lines.length && lines[j].trim().startsWith('|'); j++) {
      const row = cells(lines[j]);
      if (row.length !== header.length) throw new Error(`glossary line ${j + 1}: ${row.length} cells, header has ${header.length}`);
      if (row.every((c) => c === '')) throw new Error(`glossary line ${j + 1}: empty row`);
      t.rows.push(row);
    }
    out.push(t);
    i = j;
  }
  return out;
}

/** The "Keep in English" terms. */
export function keepTerms(md: string): string[] {
  const t = parseTables(md).find((x) => x.header[0].toLowerCase() === 'keep in english');
  if (!t) throw new Error('glossary has no "Keep in English" table');
  const terms = t.rows.map((r) => r[0]);
  if (terms.some((x) => !x)) throw new Error('glossary: empty term in "Keep in English" table');
  return terms;
}

/** The translation table, as { term -> { langCode -> wording } }. */
export function translations(md: string): { codes: string[]; rows: Record<string, Record<string, string>> } {
  const t = parseTables(md).find((x) => x.header[0].toLowerCase() === 'term');
  if (!t) throw new Error('glossary has no "Term" table');
  const codes = t.header.slice(1);
  const rows: Record<string, Record<string, string>> = {};
  for (const r of t.rows) {
    if (!r[0]) throw new Error('glossary: row with an empty term');
    if (r[0] in rows) throw new Error(`glossary: duplicate term "${r[0]}"`);
    rows[r[0]] = Object.fromEntries(codes.map((c, i) => [c, r[i + 1]]));
  }
  return { codes, rows };
}

/** Language codes in `want` that `have` lacks. */
export const missingCodes = (have: string[], want: string[]) => want.filter((c) => !have.includes(c));

/** Every string in `v` by key path. Functions are represented by their source, which holds their literal text. */
export function flatten(v: unknown, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  if (typeof v === 'string') out[prefix] = v;
  else if (typeof v === 'function') out[prefix] = v.toString();
  else if (Array.isArray(v)) v.forEach((x, i) => flatten(x, `${prefix}[${i}]`, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) flatten(x, prefix ? `${prefix}.${k}` : k, out);
  return out;
}

/** Key paths where English uses `term` but the other language's text at that path does not. */
export function lostTerms(enText: Record<string, string>, other: Record<string, string>, terms: string[]): string[] {
  const bad: string[] = [];
  for (const [path, s] of Object.entries(enText)) {
    for (const term of terms) if (s.includes(term) && other[path] !== undefined && !other[path].includes(term)) bad.push(`${path}: "${term}"`);
  }
  return bad;
}

const md = readFileSync(join(__dirname, '..', 'docs', 'i18n-glossary.md'), 'utf8');

// ---- the parser itself

test('parseTables reads header and rows, stripping backticks and edge pipes', () => {
  const [t] = parseTables('intro\n\n| A | B |\n| --- | --- |\n| `x` | y |\n| z | w |\n\nafter');
  assert.deepEqual(t.header, ['A', 'B']);
  assert.deepEqual(t.rows, [['x', 'y'], ['z', 'w']]);
});

test('parseTables finds several tables and ignores prose and lone pipe lines', () => {
  const tables = parseTables('| A |\n| --- |\n| 1 |\n\ntext with | pipe\n\n| B | C |\n|---|---|\n| 2 | 3 |');
  assert.equal(tables.length, 2);
  assert.deepEqual(tables[1].header, ['B', 'C']);
});

test('parseTables rejects a row with the wrong number of cells', () => {
  assert.throws(() => parseTables('| A | B |\n| --- | --- |\n| only one |'), /1 cells, header has 2/);
  assert.throws(() => parseTables('| A | B |\n| --- | --- |\n| 1 | 2 | 3 |'), /3 cells/);
});

test('parseTables rejects an empty row', () => {
  assert.throws(() => parseTables('| A | B |\n| --- | --- |\n|  |  |'), /empty row/);
});

test('parseTables ignores a header line that has no separator row', () => {
  assert.deepEqual(parseTables('| A | B |\n| 1 | 2 |'), []);
});

test('keepTerms and translations fail loudly when their table is missing or broken', () => {
  assert.throws(() => keepTerms('| Term | en |\n| --- | --- |\n| a | b |'), /no "Keep in English" table/);
  assert.throws(() => keepTerms('| Keep in English | Why |\n| --- | --- |\n|  | x |'), /empty term/);
  assert.throws(() => translations('| Keep in English | Why |\n| --- | --- |\n| a | b |'), /no "Term" table/);
  assert.throws(() => translations('| Term | en |\n| --- | --- |\n|  | b |'), /empty term/);
  assert.throws(() => translations('| Term | en |\n| --- | --- |\n| a | b |\n| a | c |'), /duplicate term/);
});

test('translations maps each term to its wording per language code', () => {
  const t = translations('| Term | en | vi |\n| --- | --- | --- |\n| session | session | phiên |');
  assert.deepEqual(t.codes, ['en', 'vi']);
  assert.deepEqual(t.rows.session, { en: 'session', vi: 'phiên' });
});

test('missingCodes reports language columns that are absent', () => {
  assert.deepEqual(missingCodes(['en', 'vi'], ['en', 'vi', 'ja']), ['ja']);
  assert.deepEqual(missingCodes(['en', 'vi', 'ja'], ['en', 'vi']), []);
});

test('flatten gives every string by key path, functions by their source', () => {
  const f = flatten({ a: 'x', b: { c: ['y', 'z'], d: (n: number) => `n=${n} /usage` }, e: 3 });
  assert.equal(f.a, 'x');
  assert.equal(f['b.c[1]'], 'z');
  assert.match(f['b.d'], /\/usage/);
  assert.equal('e' in f, false);
});

test('lostTerms flags a term that English uses and a translation drops', () => {
  const e = { a: 'Run /compact now', b: 'no term here', c: 'Run /usage' };
  assert.deepEqual(lostTerms(e, { a: 'Ejecuta /compact', b: 'x', c: 'Ejecuta uso' }, ['/compact', '/usage']), ['c: "/usage"']);
  assert.deepEqual(lostTerms(e, { a: 'x' }, ['/compact']), ['a: "/compact"']);
  assert.deepEqual(lostTerms(e, {}, ['/compact']), [], 'a path missing in the other language is the key-parity test\'s job');
});

// ---- the real glossary

test('the glossary has a column for every language in LANGS, and no unknown ones', () => {
  const { codes } = translations(md);
  const langs = Object.keys(LANGS);
  assert.deepEqual(missingCodes(codes, langs), [], 'add a column for the new language to docs/i18n-glossary.md');
  assert.deepEqual(missingCodes(langs, codes), [], 'glossary has a column for a language that is not in LANGS');
});

test('every glossary term has a wording in every language column', () => {
  const { rows } = translations(md);
  for (const [term, byLang] of Object.entries(rows)) {
    for (const [code, v] of Object.entries(byLang)) assert.ok(v, `glossary: "${term}" has no wording for ${code} (write "-" if none)`);
  }
});

test('glossary English column and the keep-in-English list are sane', () => {
  const terms = keepTerms(md);
  assert.ok(terms.length >= 5);
  assert.equal(new Set(terms).size, terms.length, 'duplicate keep-in-English terms');
  for (const must of ['Claude Code', '/usage', '/compact']) assert.ok(terms.includes(must), `${must} must be in the keep list`);
});

test('every keep-in-English term appears unchanged wherever en.ts uses it', () => {
  const terms = keepTerms(md);
  const enText = flatten(en);
  for (const term of terms) assert.ok(Object.values(enText).some((s) => s.includes(term)), `"${term}" is in the keep list but en.ts never uses it; remove it from the glossary`);
  for (const [code, t] of Object.entries(LANGS)) {
    if (code === 'en') continue;
    assert.deepEqual(lostTerms(enText, flatten(t), terms), [], `${code} changes a keep-in-English term`);
  }
});
