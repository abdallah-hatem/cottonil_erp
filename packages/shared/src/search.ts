/*
 * Ported from the school ERP (packages/shared/src/search.ts at 11c5a92b).
 * The one text fold for every search. `searchKey` is the JS twin of the database's
 * `search_fold(text)` (migration 202612170001_search_fold): the API folds a typed query with it
 * and the database folds the searched columns with `search_fold` into generated `search_text` /
 * `search_compact` columns (§3 payroll lookup). The two must give the same result for
 * every string — the API e2e runs `SEARCH_FIXTURE` (`apps/api/test/search-fixture.ts`) through both.
 *
 * `matchesSearch` is for in-memory checks only. The browser never searches a list of records with
 * it: the API does.
 */

/** Latin combining accents (after NFD), Arabic marks U+064B–U+0670 (incl. U+065F), the tatweel. */
const MARKS = /[\u0300-\u036F\u064B-\u0670\u0640]/g;
/** Zero-width characters: ZWSP, ZWNJ, ZWJ, LRM, RLM and the BOM. Dropped, not spaced. */
const ZERO_WIDTH = /[\u200B-\u200F\uFEFF]/g;
/**
 * Every whitespace-like character becomes one space: tab, newline, VT, FF, CR, space, NBSP, the
 * Ogham space, U+2000–U+200A, line / paragraph separators, narrow NBSP, the math and ideographic
 * spaces. Spelled out (not `\s`, which also counts the BOM) so it is the same set as the SQL fold's.
 */
const SPACES = /[\t\n\v\f\r \u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+/g;

/** A search key for `text`: digits Western, lower-cased, marks removed, Arabic letter variants folded, spaces tidied. */
export function searchKey(text: string): string {
  return (
    text
      // Arabic-Indic (U+0660–U+0669) and Persian (U+06F0–U+06F9) digits become Western first: the
      // Arabic-Indic ones sit inside the mark range below and would otherwise be deleted. Cottonil's
      // change to the school ERP's fold, which drops them.
      .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
      .normalize('NFD')
      .replace(MARKS, '')
      .replace(ZERO_WIDTH, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .toLowerCase()
      .replace(SPACES, ' ')
      .trim()
  );
}

/** A folded query: its words, and the whole of it with no spaces. */
export interface SearchTerms {
  words: string[];
  compact: string;
}

/**
 * The matching rule, shared by the database search and `matchesSearch`: a text matches when every
 * word is in it (any order, partial words), or when the query without spaces is in the text without
 * spaces — so "عبد الرحمن" / "عبدالرحمن" and "Abdel Rahman" / "Abdelrahman" find each other. Null
 * when nothing is left of the query (no search).
 */
export function searchTerms(query: string | null | undefined): SearchTerms | null {
  const key = searchKey(query ?? '');
  if (!key) return null;
  return { words: key.split(' '), compact: key.replace(/ /g, '') };
}

/** The longest text any search box sends. */
export const searchQueryMax = 100;

/**
 * A search box's text, or an address's `q`, as it is sent: trimmed. Empty (no search) when nothing
 * is left after the fold, or when it is one the API would refuse.
 */
export function typedQuery(text: string | null | undefined): string {
  const q = (text ?? '').trim();
  return q.length <= searchQueryMax && !q.includes('\0') && searchTerms(q) ? q : '';
}

/** True when `query` matches one of `texts` by the rule above (an empty query matches everything). */
export function matchesSearch(query: string, texts: readonly string[]): boolean {
  const terms = searchTerms(query);
  if (!terms) return true;
  const haystack = texts.map(searchKey).join(' ');
  return (
    terms.words.every((word) => haystack.includes(word)) ||
    haystack.replace(/ /g, '').includes(terms.compact)
  );
}
