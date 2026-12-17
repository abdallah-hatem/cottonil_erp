import { normalizeDigits } from './new-hire';

/*
 * Money as text, both ways (adapted from the school ERP `packages/shared/src/format.ts` and
 * `apps/web/src/shared/lib/grouped-number.ts`). Money is integer piastres; a float never touches
 * the digits. Figures are Western digits grouped with commas in both languages, so the summary,
 * the edit field and any later export read the same.
 */

/** Integer piastres (same as `Piastres` in the index; restated so this module has no import cycle). */
type Piastres = number;

export type MoneyLocale = 'en' | 'ar';

const PIASTRES_PER_POUND = 100;
/** The largest whole-pound part that still fits under `Number.MAX_SAFE_INTEGER` piastres. */
const MAX_SAFE_POUNDS = Math.floor(Number.MAX_SAFE_INTEGER / PIASTRES_PER_POUND);
const ARABIC_DECIMAL = /٫/g;

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** `,` and `٬` group thousands; `،` (the Arabic comma) is never part of an amount. */
const GROUPING = /[,٬]/;
const ARABIC_COMMA = '،';

/**
 * Whether the grouping in `text` (digits, dots and `,`/`٬` only) sits in valid thousands
 * positions: no separator at all, or a first group of 1–3 digits followed by groups of exactly 3,
 * and never a separator after the decimal point. `1,000.50` and `12,345,678` pass; `125,5`,
 * `1,50`, `1,0000`, `8.000,00`, `125,` and `,5` do not — a comma typed as a decimal mark must be
 * refused, never regrouped into a larger amount (spec default 6).
 */
function groupingValid(text: string): boolean {
  if (!GROUPING.test(text)) return true;
  const dot = text.indexOf('.');
  const int = dot === -1 ? text : text.slice(0, dot);
  const fraction = dot === -1 ? '' : text.slice(dot + 1);
  if (GROUPING.test(fraction)) return false;
  return /^\d{1,3}(?:[,٬]\d{3})+$/.test(int);
}

/** Western digits, `٫` as the dot, spaces gone; `،` and every other character left as they are. */
function normalized(text: string): string {
  return normalizeDigits(text).replace(/\s/g, '').replace(ARABIC_DECIMAL, '.');
}

/**
 * Text typed into a money field → non-negative integer piastres, or `null` when it is not a valid
 * amount. `,` and `٬` are grouping, but only in valid thousands positions; spaces are ignored; `٫`
 * is the decimal point; Arabic-Indic and Persian digits read as Western. At most two decimals; the
 * result stays within `Number.MAX_SAFE_INTEGER`. `'8,000.00'` → 800000, `'٣٠٠٫٥'` → 30050,
 * `'-1'` / `'0.555'` / `''` / `'125,5'` / `'8.000,00'` / `'١٢٥،٥'` → null.
 */
export function parseMoney(text: string): Piastres | null {
  const clean = normalized(text);
  if (!/^[\d.,٬]*$/.test(clean) || !groupingValid(clean)) return null;
  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(clean.replace(/[,٬]/g, ''));
  if (!match) return null;
  const pounds = (match[1] ?? '').replace(/^0+(?=\d)/, '');
  const fraction = (match[2] ?? '').padEnd(2, '0');
  if (pounds.length > String(MAX_SAFE_POUNDS).length) return null;
  const whole = Number(pounds);
  if (whole > MAX_SAFE_POUNDS) return null;
  const value = whole * PIASTRES_PER_POUND + Number(fraction);
  return value <= Number.MAX_SAFE_INTEGER ? value : null;
}

/**
 * Whether pasted or dropped text may go into a money field: only digits (any of the three digit
 * sets), dots (`.`/`٫`), spaces and `,`/`٬` grouping in valid thousands positions. A minus, a
 * letter, `،` or a misplaced comma (`1,50`, `8.000,00`) refuses the whole text.
 */
export function pastableMoney(text: string): boolean {
  const clean = normalized(text);
  return /^[\d.,٬]*$/.test(clean) && groupingValid(clean);
}

/**
 * Integer piastres → `"8,374.50"`, no currency label, sign kept (`-1` → `"-0.01"`, ASCII hyphen).
 * A non-integer input is rounded to the nearest piastre first, so drift can never show.
 */
export function formatAmount(piastres: Piastres): string {
  const whole = Math.round(piastres);
  const abs = Math.abs(whole);
  // Integer modulo, then an exact division of a multiple of 100: no float fraction is ever formed.
  const rest = abs % PIASTRES_PER_POUND;
  const pounds = (abs - rest) / PIASTRES_PER_POUND;
  const text = `${groupThousands(String(pounds))}.${String(rest).padStart(2, '0')}`;
  return whole < 0 ? `-${text}` : text;
}

/** Integer piastres → `EGP 8,374.50` (English) or `8,374.50 ج.م` (Arabic), Western digits in both. */
export function formatMoney(piastres: Piastres, locale: MoneyLocale): string {
  const amount = formatAmount(piastres);
  return locale === 'ar' ? `${amount} ج.م` : `EGP ${amount}`;
}

/*
 * Live grouping for the money field (`30000` → `30,000` while typing) with the caret kept where
 * the person is. The caret is tracked by how many meaningful characters (digits and the dot) sit
 * before it, so inserting or removing a comma never moves it. Two decimals, never negative.
 */

const MONEY_DECIMALS = 2;

export interface GroupedEdit {
  text: string;
  caret: number;
}

/**
 * Keep only what can be part of the amount: digits (Arabic-Indic and Persian become Western) and
 * the dot (`٫` reads as the dot). Commas, `٬`, spaces, a minus and letters are dropped.
 */
function meaningful(text: string): string {
  return normalizeDigits(text)
    .replace(ARABIC_DECIMAL, '.')
    .replace(/[^\d.]/g, '');
}

/** Caret index after the n-th meaningful character of `text` (commas skipped). */
function caretAfter(text: string, n: number): number {
  if (n <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== ',' && ++seen === n) return i + 1;
  }
  return text.length;
}

/** The text the edit put in: what lies between the part kept before it and the part kept after. */
function insertedText(value: string, previous: string): string {
  const most = Math.min(value.length, previous.length);
  let start = 0;
  while (start < most && value[start] === previous[start]) start++;
  let end = 0;
  while (
    end < most - start &&
    value[value.length - 1 - end] === previous[previous.length - 1 - end]
  ) {
    end++;
  }
  return value.slice(start, value.length - end);
}

/**
 * The person's edit (`value` with the caret at `caret`) → the grouped text and where the caret
 * goes, or `null` when the edit must be refused rather than trimmed: a second dot, a third
 * decimal, `،`, or a comma the edit put in that is not in a valid thousands position (`125,`,
 * `125,5`, `1,50`). `previous` is the field's text before the edit; its commas are the field's
 * own grouping, so an edit that only shifts them (typing `0` into `30,000`) regroups as usual.
 * Without `previous` the whole value counts as typed. A minus and letters are dropped.
 */
export function groupedEdit(value: string, caret: number, previous = ''): GroupedEdit | null {
  if (value.includes(ARABIC_COMMA)) return null;
  if (GROUPING.test(insertedText(value, previous))) {
    const typed = normalized(value).replace(/[^\d.,٬]/g, '');
    if (!groupingValid(typed)) return null;
  }
  const kept = meaningful(value);
  if (!new RegExp(`^\\d*(\\.\\d{0,${MONEY_DECIMALS}})?$`).test(kept)) return null;

  const [rawInt = '', dec] = kept.split('.');
  const int = rawInt.replace(/^0+(?=\d)/, '');
  const zerosDropped = rawInt.length - int.length;
  const zeroAdded = dec !== undefined && int === '';
  const text = `${groupThousands(zeroAdded ? '0' : int)}${dec === undefined ? '' : `.${dec}`}`;

  const before = meaningful(value.slice(0, caret));
  const leadingZeros = /^(0*)/.exec(before)?.[1]?.length ?? 0;
  let n = before.length - Math.min(zerosDropped, leadingZeros);
  if (zeroAdded && n > 0) n += 1;
  return { text, caret: caretAfter(text, n) };
}

/**
 * Backspace right after a comma (or Delete right before one) removes the digit beyond it — the
 * comma would only come straight back. Returns the edit to apply, or `null` for a normal key.
 */
export function deleteAcrossComma(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  key: string,
): { value: string; caret: number } | null {
  if (selectionStart !== selectionEnd) return null;
  const at = selectionStart;
  if (key === 'Backspace' && at >= 2 && value[at - 1] === ',') {
    return { value: value.slice(0, at - 2) + value.slice(at - 1), caret: at - 2 };
  }
  if (key === 'Delete' && value[at] === ',' && at + 1 < value.length) {
    return { value: value.slice(0, at + 1) + value.slice(at + 2), caret: at + 1 };
  }
  return null;
}
