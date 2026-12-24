// Egyptian national ID: C YYMMDD GG SSSS K
// C century (2 = 1900s, 3 = 2000s), GG governorate of birth, K the check digit.
const GOVERNORATE_CODES = new Set([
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
  // Born abroad.
  '88',
]);

const WEIGHTS = [2, 7, 6, 5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

export function isoDate(year: number, month: string, day: string): string | null {
  const iso = `${String(year).padStart(4, '0')}-${month}-${day}`;
  const parsed = new Date(iso);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso
    ? iso
    : null;
}

// GUESS until checked against more cards: some sources map a remainder of 0 or 1
// differently. Keep the rule here only, so a correction is a one-line change.
export function checkDigit(first13: string): number {
  if (!/^\d{13}$/.test(first13)) throw new Error('checkDigit needs 13 digits');
  const sum = WEIGHTS.reduce((total, weight, i) => total + weight * Number(first13[i]), 0);
  return (11 - (sum % 11)) % 10;
}

// The birth date encoded in the ID, or null when century, date or governorate are invalid.
// It does not verify the check digit: use isValidEgyptianId for that.
export function decodeEgyptianIdBirthDate(digits: string): string | null {
  if (!/^[23]\d{13}$/.test(digits)) return null;
  if (!GOVERNORATE_CODES.has(digits.slice(7, 9))) return null;
  const century = digits[0] === '2' ? 1900 : 2000;
  return isoDate(century + Number(digits.slice(1, 3)), digits.slice(3, 5), digits.slice(5, 7));
}

export function isValidEgyptianId(id: string): boolean {
  return decodeEgyptianIdBirthDate(id) !== null && checkDigit(id.slice(0, 13)) === Number(id[13]);
}
