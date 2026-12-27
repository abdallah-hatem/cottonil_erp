import type { ScanResult, Suggestion } from '@cottonil/shared';
import { decodeEgyptianIdBirthDate, isoDate, isValidEgyptianId } from '@cottonil/shared';

function dateValue(line: string): string | null {
  const match = /\b(\d{4}|\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{1,2})\b/.exec(line);
  if (!match) return null;
  const [, a, month, b] = match;
  const [year, day] = a.length === 4 ? [a, b] : [b, a];
  // A year before 1900 is a misread digit: no employee was born then.
  if (year.length !== 4 || Number(year) < 1900) return null;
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

export function suggest(text: string, kind: ScanResult['kind'] = 'nationalId'): Suggestion[] {
  const lines = text
    .normalize('NFKC')
    .replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15))
    .replace(/[\u0640\u064b-\u065f\u200e\u200f\u202a-\u202e]/g, '')
    .split(/\r?\n/)
    .map((s) => s.trim().replace(/\s+/g, ' '));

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

  return [
    { field: 'fullName', value: fullName, needsReview: true },
    { field: 'nationalId', value: nationalId, needsReview: true },
    { field: 'birthDate', value: birthDate, needsReview: true },
  ];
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
