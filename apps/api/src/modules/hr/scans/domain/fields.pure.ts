import type { ScanResult, Suggestion } from '@cottonil/shared';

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

// Certificates may list parents, so only an explicit child label can identify the hire.
const subjectId =
  /^(?:(?:child|newborn|subject|baby)(?:['’]s)? (?:national )?id(?: number)?|national id (?:of (?:the )?)?(?:child|newborn)|(?:الرقم القومي|رقم قومي) (?:للمولود|للمولودة|للطفل|للطفلة|المولود|المولودة|الطفل|الطفلة))[:\s-]+/iu;
const cardId = /^(?:national id(?: number)?|id number|الرقم القومي|رقم قومي)[:\s-]+/iu;

function identityNumber(lines: string[], kind: ScanResult['kind']) {
  const label = kind === 'birthCertificate' ? subjectId : cardId;
  const candidates = new Set<string>();
  for (const line of lines) {
    if (!label.test(line)) continue;
    const digits = line.replace(label, '').replace(/[ -]/g, '');
    if (!/^\d{14}$/.test(digits)) return null;
    candidates.add(digits);
  }
  return candidates.size === 1 ? [...candidates][0] : null;
}

// Demo forms use one labelled field per line. Never infer missing values from the ID.
export function suggest(text: string, kind: ScanResult['kind'] = 'nationalId'): Suggestion[] {
  const lines = text
    .normalize('NFKC')
    .replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15))
    .replace(/[\u0640\u064b-\u065f\u200e\u200f\u202a-\u202e]/g, '')
    .split(/\r?\n/)
    .map((s) => s.trim().replace(/\s+/g, ' '));
  const nameLabel =
    /^(?:full name|name|ال[اإأ]سم(?: بالكامل| الكامل| الرباعي)?|[اإأ]سم المولود)[:\s-]+/iu;
  const name = lines
    .find((line) => nameLabel.test(line))
    ?.replace(nameLabel, '')
    .trim();
  const fullName = name && /^[\p{L} .'-]{2,150}$/u.test(name) ? name : null;
  const birthLabel = /^(?:date of birth|birth date|dob|تاريخ (?:ال)?ميلاد)[:\s-]+/iu;
  const birth = lines
    .filter((line) => birthLabel.test(line))
    .map((line) => dateValue(line.replace(/\s*([./-])\s*/g, '$1')))
    .find(Boolean);
  return [
    { field: 'fullName', value: fullName, needsReview: true },
    { field: 'nationalId', value: identityNumber(lines, kind), needsReview: true },
    {
      field: 'birthDate',
      value: birth ?? null,
      needsReview: true,
    },
  ];
}
