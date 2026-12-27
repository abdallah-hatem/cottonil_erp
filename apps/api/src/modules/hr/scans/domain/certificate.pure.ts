import type { Suggestion } from '@cottonil/shared';
import { cairoDay, decodeEgyptianIdBirthDate, isoDate, isoDay } from '@cottonil/shared';

/**
 * The computer-printed Egyptian birth certificate («صورة قيد الميلاد»). Its values carry no labels
 * of their own: the child's number is under the title, the child's first name alone on a line above
 * «الجنسية / الديانة», the birth date in words, then each parent's full name above their own
 * «الديانة» row. So fields are found by the order of the rows, not by a label beside the value.
 */
export interface PageLine {
  text: string;
  top: number;
  bottom: number;
}

export interface CertificateLayout {
  /** Where the child's details start; the child's number is above it, the parents' below. */
  childTop: number;
  firstName: string | null;
  fatherName: string | null;
  motherName: string | null;
  birthDate: string | null;
  /** The strip of the page each name is printed in, just above that person's status row. */
  gaps: Record<'firstName' | 'fatherName' | 'motherName', { top: number; bottom: number }>;
}

/** For comparison only: one spelling for each letter OCR and print vary on, no marks. */
const fold = (text: string) =>
  text
    .normalize('NFKC')
    .replace(/[\u0640\u064b-\u065f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىئی]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ک/g, 'ك');

const wordsOf = (text: string) => fold(text).match(/\p{Script=Arabic}+/gu) ?? [];

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(
        previous[j] + 1,
        row[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    previous = row;
  }
  return previous[b.length];
}

/** Whether a line prints `label`, up to `slips` misread letters. */
const says = (words: string[], label: string, slips: number) =>
  words.some((word) => editDistance(word, label) <= slips);

const isStatusRow = (words: string[]) => says(words, 'الجنسيه', 2) || says(words, 'الديانه', 2);
const isDateRow = (words: string[]) => says(words, 'تاريخ', 1) && says(words, 'الميلاد', 2);
const isPlaceRow = (words: string[]) => says(words, 'محل', 0) && says(words, 'الميلاد', 2);

/** A line that is a person's name and nothing else, or null. */
function nameOn(line: PageLine | undefined, minWords: number): string | null {
  if (!line) return null;
  const words = line.text
    .normalize('NFKC')
    .replace(/[\u0640\u064b-\u065f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .split(/\s+/)
    .filter(Boolean);
  // The frame and the paper's edge read as «|», «ا» or «1» at either end of a line.
  const stray = (word: string) => (word.match(/\p{L}/gu)?.length ?? 0) < 2;
  while (words.length && stray(words[0])) words.shift();
  while (words.length && stray(words[words.length - 1])) words.pop();
  // Anything but Arabic letters in between is a data row or a misread one: never guess from it.
  if (!words.every((word) => /^(?:(?=\p{L})\p{Script=Arabic}){2,}$/u.test(word))) return null;
  const text = words.join(' ');
  if (words.length < minWords || words.length > 8 || text.length > 100) return null;
  const read = wordsOf(text);
  const label = says(read, 'بيانات', 2) || (says(read, 'الرقم', 1) && says(read, 'القومي', 1));
  return label ? null : text;
}

/** The name nearest the bottom of a strip, under its section's heading. */
export function lastName(lines: PageLine[], minWords: number): string | null {
  const names = [...lines].sort((a, b) => b.top - a.top).map((line) => nameOn(line, minWords));
  return names.find(Boolean) ?? null;
}

/** The rows that place the child and the father, or null when this is not such a certificate. */
export function certificateLayout(
  page: PageLine[],
  today = isoDay(cairoDay()),
): CertificateLayout | null {
  // A row has a word on it; the rest are specks and edges.
  const lines = page
    .filter((line) => wordsOf(line.text).some((word) => word.length > 1))
    .sort((a, b) => a.top - b.top);
  const words = lines.map((line) => wordsOf(line.text));
  const birthRows = words.flatMap((w, i) => (isDateRow(w) || isPlaceRow(w) ? [i] : []));
  if (!birthRows.length) return null;
  // The child's own status row, or their section's heading when that row was skipped, comes before
  // the birth rows. A photo that cuts both off starts at a parent's row, and a parent must never
  // be read as the child.
  const statusRow = words.findIndex(isStatusRow);
  const heading = words.findIndex((w) => says(w, 'بيانات', 2) && says(w, 'المولود', 1));
  const childRow = statusRow >= 0 && statusRow < birthRows[0] ? statusRow : birthRows[0];
  if (childRow === birthRows[0] && !(heading >= 0 && heading < childRow)) return null;
  const lastBirthRow = birthRows[birthRows.length - 1];
  const fatherRow = words.findIndex((w, i) => i > lastBirthRow && isStatusRow(w));
  // The father has two status rows. The mother's is the next one after both, or, when one of his
  // was skipped, one with two other lines above it (her heading and name): a single stray line
  // inside his part is never taken for her name.
  const motherRow =
    fatherRow < 0
      ? -1
      : words.findIndex(
          (w, i) =>
            i > fatherRow + 1 &&
            isStatusRow(w) &&
            !isStatusRow(words[i - 1]) &&
            (!isStatusRow(words[i - 2]) ||
              words.slice(fatherRow, i - 1).filter(isStatusRow).length > 1),
        );
  const dateRow = words.findIndex(isDateRow);
  // From under the section's heading, or from the misread line itself, down to the status row.
  const gapAbove = (row: number) => {
    const before = lines[row - 1];
    if (!before) return { top: 0, bottom: 0 };
    const heading = says(words[row - 1], 'بيانات', 2);
    return { top: heading ? before.bottom : before.top - 10, bottom: lines[row].top };
  };
  return {
    gaps: {
      firstName: gapAbove(childRow),
      fatherName: fatherRow > lastBirthRow + 1 ? gapAbove(fatherRow) : { top: 0, bottom: 0 },
      motherName: motherRow > 0 ? gapAbove(motherRow) : { top: 0, bottom: 0 },
    },
    childTop: lines[childRow].top,
    firstName: nameOn(lines[childRow - 1], 1),
    fatherName: fatherRow > lastBirthRow + 1 ? nameOn(lines[fatherRow - 1], 2) : null,
    motherName: motherRow > 0 ? nameOn(lines[motherRow - 1], 2) : null,
    birthDate:
      dateRow < 0
        ? null
        : dateInWords(
            [lines[dateRow], lines[dateRow + 1]].map((l) => l?.text ?? ''),
            today,
          ),
  };
}

const MONTHS: [string, string][] = [
  ['يناير', '01'],
  ['فبراير', '02'],
  ['مارس', '03'],
  ['ابريل', '04'],
  ['مايو', '05'],
  ['يونيو', '06'],
  ['يونيه', '06'],
  ['يوليو', '07'],
  ['يوليه', '07'],
  ['اغسطس', '08'],
  ['سبتمبر', '09'],
  ['اكتوبر', '10'],
  ['نوفمبر', '11'],
  ['ديسمبر', '12'],
];

const UNITS: [string, number][] = [
  ['واحد', 1],
  ['احدي', 1],
  ['احد', 1],
  ['اول', 1],
  ['الاول', 1],
  ['اثنان', 2],
  ['اثنين', 2],
  ['اثنا', 2],
  ['اثني', 2],
  ['ثلاثه', 3],
  ['ثلاث', 3],
  ['اربعه', 4],
  ['اربع', 4],
  ['خمسه', 5],
  ['خمس', 5],
  ['سته', 6],
  ['ست', 6],
  ['سبعه', 7],
  ['سبع', 7],
  ['ثمانيه', 8],
  ['ثماني', 8],
  ['ثمان', 8],
  ['تسعه', 9],
  ['تسع', 9],
];
const TENS: [string, number][] = (
  [
    ['عشر', 20],
    ['ثلاث', 30],
    ['اربع', 40],
    ['خمس', 50],
    ['ست', 60],
    ['سبع', 70],
    ['ثمان', 80],
    ['تسع', 90],
  ] as const
).flatMap(([stem, value]): [string, number][] => [
  [stem + 'ون', value],
  [stem + 'ين', value],
]);

/** 1–99 by its spelling with no spaces and no «و»: the print often runs words together. */
const BELOW_100 = new Map<string, number>([
  ...UNITS,
  ...TENS,
  ['عشر', 10],
  ['عشره', 10],
  ...UNITS.flatMap(([unit, value]): [string, number][] => [
    [unit + 'عشر', value + 10],
    [unit + 'عشره', value + 10],
  ]),
  ...UNITS.flatMap(([unit, value]) =>
    TENS.map(([ten, tenValue]): [string, number] => [unit + 'و' + ten, value + tenValue]),
  ),
]);

/** Years as the certificate spells them: «الف و تسعمائه و …», «الفان و …». */
function yearOf(spelled: string): number | null {
  const match = /^(?:(الفو?تسع(?:مايه|ميه))|(الفان|الفين))(?:و(.+))?$/u.exec(spelled);
  if (!match) return null;
  const century = match[1] ? 1900 : 2000;
  if (!match[3]) return century;
  // «وواحد» may lose one of its two letters و.
  const rest = BELOW_100.get(match[3]) ?? BELOW_100.get('و' + match[3]);
  return rest === undefined ? null : century + rest;
}

/**
 * The birth date spelled out: «اثنان وعشرون من أغسطس», then «عام ألفان وواحد» on the same row or
 * the next. Every word must be understood, or nothing is offered: a dropped word is another date.
 */
export function dateInWords(rows: string[], today: string): string | null {
  // A lone letter other than «و» is the frame or the paper's edge, not part of a word.
  const text = rows
    .flatMap((row) => wordsOf(row).filter((word) => word.length > 1 || word === 'و'))
    .join('');
  const start = /ال?ميلاد[هه]?/u.exec(text);
  const spelled = start ? text.slice(start.index + start[0].length) : text;
  for (const [name, month] of MONTHS) {
    const at = spelled.indexOf(name);
    if (at < 0) continue;
    const day = BELOW_100.get(spelled.slice(0, at).replace(/من$/u, ''));
    const year = yearOf(spelled.slice(at + name.length).replace(/^(?:عام|سنه)/u, ''));
    if (!day || day > 31 || !year) return null;
    const date = isoDate(year, month, String(day).padStart(2, '0'));
    return date && date <= today ? date : null;
  }
  return null;
}

/**
 * What the certificate suggests. The full name is the child's first name before the father's full
 * name, and only when both were read.
 *
 * One number in ten passes the check digit by chance, so a misread one can look valid. The date in
 * words is the second witness: when it differs from the number's date, or the number's date is in
 * the future, the number is not offered and HR enters what the paper says.
 */
export function certificateFields(
  layout: CertificateLayout,
  read: string | null,
  today = isoDay(cairoDay()),
): Suggestion[] {
  const encoded = read ? decodeEgyptianIdBirthDate(read) : null;
  const printed = layout.birthDate;
  const possible = encoded !== null && encoded <= today;
  const agrees = possible && (!printed || printed === encoded);
  const fullName =
    layout.firstName && layout.fatherName ? `${layout.firstName} ${layout.fatherName}` : null;
  return [
    { field: 'fullName', value: fullName, needsReview: true },
    { field: 'nationalId', value: agrees ? read : null, needsReview: true },
    // Two possible dates that differ: neither is offered (§2).
    { field: 'birthDate', value: agrees ? encoded : possible ? null : printed, needsReview: true },
    { field: 'motherName', value: layout.motherName, needsReview: true },
  ];
}
