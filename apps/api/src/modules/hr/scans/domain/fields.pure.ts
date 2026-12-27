import type { Religion, ScanResult, Suggestion } from '@cottonil/shared';
import { decodeEgyptianIdBirthDate, isoDate, isValidEgyptianId } from '@cottonil/shared';
import { correctName } from './names.pure';

function dateValue(line: string): string | null {
  const match = /\b(\d{4}|\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{1,2})\b/.exec(line);
  if (!match) return null;
  const [, a, month, b] = match;
  const [year, day] = a.length === 4 ? [a, b] : [b, a];
  if (year.length !== 4) return null;
  return isoDate(Number(year), month.padStart(2, '0'), day.padStart(2, '0'));
}

// Certificates may list parents, so only an explicit child label can identify the hire.
const subjectId =
  /^(?:(?:child|newborn|subject|baby)(?:['’]s)? (?:national )?id(?: number)?|national id (?:of (?:the )?)?(?:child|newborn)|(?:الرقم القومي|رقم قومي) (?:للمولود|للمولودة|للطفل|للطفلة|المولود|المولودة|الطفل|الطفلة))[:\s-]+/iu;
const cardId = /^(?:national id(?: number)?|id number|الرقم القومي|رقم قومي)[:\s-]+/iu;

function labeledIdentityNumber(
  lines: string[],
  kind: ScanResult['kind'],
): { matchedLabel: boolean; value: string | null } {
  const label = kind === 'birthCertificate' ? subjectId : cardId;
  const candidates = new Set<string>();
  let matchedLabel = false;
  for (const line of lines) {
    if (!label.test(line)) continue;
    matchedLabel = true;
    const digits = line.replace(label, '').replace(/[ -]/g, '');
    // A labeled number that is not a valid national ID is never suggested.
    if (!isValidEgyptianId(digits)) return { matchedLabel: true, value: null };
    candidates.add(digits);
  }
  return { matchedLabel, value: candidates.size === 1 ? [...candidates][0] : null };
}

function standaloneEgyptianId(lines: string[]): string | null {
  const candidates = new Set<string>();
  for (const line of lines) {
    const compact = line.replace(/(?<=\d)[ -]+(?=\d)/g, '');
    for (const match of compact.matchAll(/(?<!\d)(\d{14})(?!\d)/g)) {
      const digits = match[1];
      if (isValidEgyptianId(digits)) candidates.add(digits);
    }
  }
  return candidates.size === 1 ? [...candidates][0] : null;
}

const CARD_SIGNAL =
  /(?:جمهوري[ةه]|بطاق[ةه]|الشخصي[ةه]|الرقم\s+القومي|تاريخ\s+الميلاد|رقم\s+المصنع)/u;
const ID_BOILERPLATE =
  /(?:جمهوري[ةه]|مصر|العربي[ةه]|بطاق[ةه]|تحقيق|الشخصي[ةه]|الصور[ةه]|الرقم|القومي|الميلاد|المصنع|تاريخ|الإصدار|الانتهاء|الديان[ةه]|النوع|المهن[ةه]|الحال[ةه]|الاجتماعي[ةه]|الإقام[ةه]|الاسم|الأول|باقي|وزار[ةه]|الداخلي[ةه]|شارع|قسم|مركز|محافظ[ةه]|مدين[ةه]|قرية|الجيز[ةه]|القاهر[ةه]|الإسكندري[ةه]|ذكر|أنثى|مسلم|مسيحي|أعزب|متزوج)/u;

export function unlabeledArabicCardName(lines: string[]): string | null {
  const nameLines: string[] = [];
  for (const line of lines) {
    if (!line || /\d/.test(line) || ID_BOILERPLATE.test(line)) continue;
    const cleaned = line
      .replace(/[^\p{Script=Arabic}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) continue;
    const words = cleaned.split(' ').filter((w) => w.length >= 2);
    if (words.length < 1 || words.length > 5) continue;
    nameLines.push(words.join(' '));
    const combinedWords = nameLines.join(' ').split(' ');
    if (nameLines.length === 2 || combinedWords.length >= 4) break;
  }
  if (!nameLines.length) return null;
  const full = nameLines.join(' ').trim();
  const wordCount = full.split(' ').length;
  return wordCount >= 2 && full.length <= 150 ? full : null;
}

/** OCR text as lines: Western digits, no tatweel, marks or bidi controls, Persian letter forms
 * (ی, ک) folded to Arabic, single spaces. */
export function textLines(text: string): string[] {
  return text
    .normalize('NFKC')
    .replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15))
    .replace(/[\u0640\u064b-\u065f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\u06cc/g, 'ي')
    .replace(/\u06a9/g, 'ك')
    .split(/\r?\n/)
    .map((s) => s.trim().replace(/\s+/g, ' '));
}

// «اسم الأم», «إسم الام», «الأم», «Mother's name»: the label, then the name on the same line or,
// in a table layout, on the next.
const motherLabel =
  /^(?:(?:[اإأ]سم\s*)?ال[اأإآ]م(?:\s*بالكامل)?|mother(?:['’]s)?\s*(?:full\s*)?name)(?=[\s:\-]|$)[\s:\-]*/iu;
// Where the next column of a certificate starts: never part of the mother's name.
const nextLabel =
  /(?:^|\s)(?:ال)?(?:ديان|جنسي|رقم|تاريخ|محل|مهن|religion|nationality|national|date|place).*$/iu;

function personName(raw: string): string | null {
  const cleaned = raw
    .replace(nextLabel, '')
    .replace(/[^\p{L}\s'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = cleaned.split(' ').filter((w) => w.length >= 2);
  if (words.length < 2 || words.length > 8) return null;
  const name = words.join(' ');
  return name.length <= 150 ? name : null;
}

// Words of a certificate's own print, never part of a name.
const CERTIFICATE_WORDS =
  /^(?:بيانات|الديان[ةه]|الجنسي[ةه]|مصر|مصري[ةه]?|مسلم[ةه]?|مسيحي[ةه]?|تاريخ|الميلاد|محل|النوع|ذكر|انثى|أنثى|عام|الرقم|القومي|رقم|المولود|الاب|الأب|الام|الأم)$/u;

/** The Arabic name on a noisy line: its Arabic words of two letters or more, print words dropped. */
function arabicName(line: string): string | null {
  const words = line
    .replace(/[^\p{Script=Arabic}\s]/gu, ' ')
    .replace(/[\u0660-\u0669]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !CERTIFICATE_WORDS.test(w));
  if (words.length < 2 || words.length > 6) return null;
  const name = words.join(' ');
  return name.length <= 150 ? name : null;
}

const motherSection = /بيانات\s*ال[اأإآ]م(?![\p{L}])/u;
// The mother's religion is printed in the feminine; the child's and father's are not.
const feminineReligion = /(?:مسلم|مسيحي)[ةه](?![\p{L}])/u;

/**
 * The mother's full name on a birth certificate, or null: after a «اسم الأم» label; else the
 * first name under the «بيانات الأم» heading; else, on the computerized certificate whose
 * headings OCR loses, the name just above the mother's (feminine) religion.
 */
export function motherNameOf(lines: string[]): string | null {
  for (let i = 0; i < lines.length; i++) {
    if (!motherLabel.test(lines[i])) continue;
    const rest = lines[i].replace(motherLabel, '');
    const name = personName(rest) ?? (!rest.trim() ? personName(lines[i + 1] ?? '') : null);
    if (name) return name;
  }
  const heading = lines.findIndex((line) => motherSection.test(line));
  if (heading >= 0) {
    for (const line of lines.slice(heading + 1, heading + 4)) {
      const name = arabicName(line);
      if (name) return name;
    }
  }
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!feminineReligion.test(lines[i])) continue;
    for (const line of lines.slice(Math.max(0, i - 3), i).reverse()) {
      const name = arabicName(line);
      if (name) return name;
    }
  }
  return null;
}

/** The religion the ID card's back prints (مسلم / مسيحي / يهودي, either gender), as a code. */
export function religionOf(lines: string[]): Religion | null {
  const found = new Set<Religion>();
  for (const line of lines) {
    if (/مسلم/u.test(line)) found.add('muslim');
    if (/مسيح|قبط/u.test(line)) found.add('christian');
    if (/يهود/u.test(line)) found.add('jewish');
  }
  return found.size === 1 ? [...found][0] : null;
}

const DATE_RUN =
  /\d{4}\s*[/\-.]\s*\d{1,2}\s*[/\-.]\s*\d{1,2}|\d{1,2}\s*[/\-.]\s*\d{1,2}\s*[/\-.]\s*\d{4}/g;

/**
 * The ID card's expiry: the date after «سارية حتى» (or a bare «حتى»), else the latest future date on
 * the back — its issue date is always in the past.
 */
export function expiryOf(lines: string[], today: string): string | null {
  const text = lines.join('\n');
  const anchored = /(?:سار[يى][ةه]\s*)?حت[ىي][^\d\n]{0,8}(\d[\d\s/\-.]{6,12}\d)/u.exec(text);
  if (anchored) {
    const date = (anchored[1].replace(/\s+/g, '').match(DATE_RUN) ?? [])[0];
    const iso = date && dateValue(date);
    if (iso) return iso;
  }
  const future = (text.match(DATE_RUN) ?? [])
    .map((m) => dateValue(m.replace(/\s+/g, '')))
    .filter((d): d is string => !!d && d > today)
    .sort();
  return future.length ? future[future.length - 1] : null;
}

const ADDRESS_NOISE = /(?:جمهوري[ةه]|العربي[ةه]|بطاق[ةه]|تحقيق|الشخصي[ةه]|الرقم\s*القومي)/u;

/**
 * The address on an ID card's front, from the crop under the name: up to two lines of Arabic
 * text (a house number may lead them), joined with « - ». OCR debris and header words are dropped.
 */
export function cardAddressOf(lines: string[]): string | null {
  const kept: string[] = [];
  for (const line of lines) {
    if (!line || ADDRESS_NOISE.test(line) || /\d{8,}/.test(line)) continue;
    const letters = line.match(/\p{Script=Arabic}/gu)?.length ?? 0;
    const visible = line.replace(/\s/g, '').length;
    if (letters < 3 || letters / visible < 0.6) continue;
    const tokens = line
      .replace(/[^\p{Script=Arabic}0-9\-/\s]/gu, ' ')
      .split(/\s+/)
      .filter(Boolean);
    // A lone letter at an edge is debris, but «ش» (شارع) leads many addresses.
    const stray = (t: string) => t.length === 1 && !/[\dش]/.test(t);
    while (tokens.length && stray(tokens[0])) tokens.shift();
    while (tokens.length && stray(tokens[tokens.length - 1])) tokens.pop();
    const cleaned = tokens
      .join(' ')
      .replace(/^[-/]+|[-/]+$/g, '')
      .trim();
    if (cleaned.length >= 3) kept.push(cleaned);
    if (kept.length === 2) break;
  }
  const address = kept.join(' - ');
  return address && address.length <= 300 ? address : null;
}

/** What the ID card's back says besides its number: religion and expiry date. */
export function backCardFields(text: string, today: string): Suggestion[] {
  const lines = textLines(text);
  return [
    { field: 'religion', value: religionOf(lines), needsReview: true },
    { field: 'idExpiryDate', value: expiryOf(lines, today), needsReview: true },
  ];
}

export function suggest(text: string, kind: ScanResult['kind'] = 'nationalId'): Suggestion[] {
  const lines = textLines(text);

  const labeled = labeledIdentityNumber(lines, kind);
  const unlabeledId =
    kind === 'nationalId' && !labeled.matchedLabel ? standaloneEgyptianId(lines) : null;
  const nationalId = labeled.matchedLabel ? labeled.value : unlabeledId;

  const nameLabel =
    /^(?:full name|name|ال[اإأ]سم(?: بالكامل| الكامل| الرباعي)?|[اإأ]سم المولود)[:\s-]+/iu;
  const labeledName = lines
    .find((line) => nameLabel.test(line))
    ?.replace(nameLabel, '')
    .trim();
  const validLabeledName =
    labeledName && /^[\p{L} .'-]{2,150}$/u.test(labeledName) ? labeledName : null;
  const looksLikeEgyptianCard =
    kind === 'nationalId' && (Boolean(unlabeledId) || lines.some((line) => CARD_SIGNAL.test(line)));
  const fullName =
    validLabeledName ?? (looksLikeEgyptianCard ? unlabeledArabicCardName(lines) : null);

  const birthLabel = /^(?:date of birth|birth date|dob|تاريخ (?:ال)?ميلاد)[:\s-]+/iu;
  const labeledBirth = lines
    .filter((line) => birthLabel.test(line))
    .map((line) => dateValue(line.replace(/\s*([./-])\s*/g, '$1')))
    .find(Boolean);
  const birthDate =
    labeledBirth ??
    (kind === 'nationalId' && unlabeledId ? decodeEgyptianIdBirthDate(unlabeledId) : null);

  const fields: Suggestion[] = [
    { field: 'fullName', value: fullName, needsReview: true },
    { field: 'nationalId', value: nationalId, needsReview: true },
    { field: 'birthDate', value: birthDate, needsReview: true },
  ];
  if (kind === 'birthCertificate') {
    const mother = motherNameOf(lines);
    fields.push({ field: 'motherName', value: mother && correctName(mother), needsReview: true });
  }
  return fields;
}

export interface CardDigits {
  nationalId: string | null;
  printedBirthDate: string | null;
}

// Front of an ID card: the glyph reader's values win; text-found values only fill
// a field it left empty, and only when valid. The ID's check digit is the stronger
// evidence, so a printed birth date that disagrees with the ID is left for HR.
export function frontCardFields(textFields: Suggestion[], glyphs: CardDigits): Suggestion[] {
  const text = (field: Suggestion['field']) =>
    textFields.find((f) => f.field === field)?.value ?? null;
  const textId = text('nationalId');
  const nationalId = glyphs.nationalId ?? (textId && isValidEgyptianId(textId) ? textId : null);
  const printed = glyphs.printedBirthDate ?? text('birthDate');
  const encoded = nationalId ? decodeEgyptianIdBirthDate(nationalId) : null;
  const birthDate = !nationalId ? printed : !printed || printed === encoded ? encoded : null;
  return [
    { field: 'fullName', value: text('fullName'), needsReview: true },
    { field: 'nationalId', value: nationalId, needsReview: true },
    { field: 'birthDate', value: birthDate, needsReview: true },
  ];
}
