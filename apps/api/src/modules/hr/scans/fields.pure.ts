import type { Suggestion } from '@cottonil/shared';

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

// Demo forms use one labelled field per line. Never infer missing values from the ID.
export function suggest(text: string): Suggestion[] {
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
  const ids = lines.map((line) => line.replace(/[ -]/g, '').match(/(?<!\d)\d{14}(?!\d)/)?.[0]);
  const birthLabel = /^(?:date of birth|birth date|dob|تاريخ (?:ال)?ميلاد)[:\s-]+/iu;
  const birth = lines
    .filter((line) => birthLabel.test(line))
    .map((line) => dateValue(line.replace(/\s*([./-])\s*/g, '$1')))
    .find(Boolean);
  return [
    { field: 'fullName', value: fullName, needsReview: true },
    { field: 'nationalId', value: ids.find(Boolean) ?? null, needsReview: true },
    {
      field: 'birthDate',
      value: birth ?? null,
      needsReview: true,
    },
  ];
}
