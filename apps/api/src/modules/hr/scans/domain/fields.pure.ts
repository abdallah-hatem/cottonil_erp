import type { ScanResult, Suggestion } from '@cottonil/shared';

const EGYPT_GOV_CODES = new Set([
  '01',
  '02',
  '03',
  '04',
  '11',
  '12',
  '13',
  '14',
  '15',
  '16',
  '17',
  '18',
  '19',
  '21',
  '22',
  '23',
  '24',
  '25',
  '26',
  '27',
  '28',
  '29',
  '31',
  '32',
  '33',
  '34',
  '35',
  '88',
]);

function dateValue(line: string): string | null {
  const match = /\b(\d{4}|\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{1,2})\b/.exec(line);
  if (!match) return null;
  const [, a, month, b] = match;
  const [year, day] = a.length === 4 ? [a, b] : [b, a];
  const iso = [year, month.padStart(2, '0'), day.padStart(2, '0')].join('-');
  const parsed = new Date(iso);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso
    ? iso
    : null;
}

export function decodeEgyptianIdBirthDate(digits: string): string | null {
  if (!/^[23]\d{13}$/.test(digits)) return null;
  if (!EGYPT_GOV_CODES.has(digits.slice(7, 9))) return null;
  const century = digits[0] === '2' ? 1900 : 2000;
  const year = century + Number(digits.slice(1, 3));
  const month = digits.slice(3, 5);
  const day = digits.slice(5, 7);
  const iso = `${year}-${month}-${day}`;
  const parsed = new Date(iso);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso
    ? iso
    : null;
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
    if (!/^\d{14}$/.test(digits)) return { matchedLabel: true, value: null };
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
      if (decodeEgyptianIdBirthDate(digits)) candidates.add(digits);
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
