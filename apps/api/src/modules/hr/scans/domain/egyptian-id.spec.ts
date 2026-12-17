import { checkDigit, decodeEgyptianIdBirthDate, isValidEgyptianId } from './egyptian-id.pure';

// Synthetic IDs only: never a real card number.
const withCheck = (first13: string) => first13 + checkDigit(first13);

test('a synthetic ID built with the formula (never the owner’s): valid', () => {
  // 2 98 06 17 01 1234 → Σ dᵢ·wᵢ = 192, 192 mod 11 = 5, (11 − 5) mod 10 = 6.
  expect(checkDigit('2980617011234')).toBe(6);
  expect(isValidEgyptianId('29806170112346')).toBe(true);
  expect(decodeEgyptianIdBirthDate('29806170112346')).toBe('1998-06-17');
});

test('same with last digit 2: invalid', () => {
  expect(isValidEgyptianId('29806170112342')).toBe(false);
});

test.each(['1', '4'])('century digit %s: invalid', (century) => {
  const id = withCheck(century + '980617011234');
  expect(isValidEgyptianId(id)).toBe(false);
  expect(decodeEgyptianIdBirthDate(id)).toBeNull();
});

test('YYMMDD = 000230: invalid (Feb 30)', () => {
  expect(isValidEgyptianId(withCheck('2000230011234'))).toBe(false);
  expect(isValidEgyptianId(withCheck('3000230011234'))).toBe(false);
  // The same serial on a real day is valid, so only the date fails.
  expect(isValidEgyptianId(withCheck('3000228011234'))).toBe(true);
});

test('governorate 05: invalid', () => {
  expect(isValidEgyptianId(withCheck('2980617051234'))).toBe(false);
});

test('governorate 88 (born abroad): valid', () => {
  expect(isValidEgyptianId(withCheck('2980617881234'))).toBe(true);
});

test('remainder 0 and 1 cases: follow the one formula, each tested', () => {
  // Σ dᵢ·wᵢ mod 11 = 0 → (11 − 0) mod 10 = 1.
  expect(checkDigit('2950617012305')).toBe(1);
  expect(isValidEgyptianId('29506170123051')).toBe(true);
  expect(isValidEgyptianId('29506170123050')).toBe(false);
  // Σ dᵢ·wᵢ mod 11 = 1 → (11 − 1) mod 10 = 0.
  expect(checkDigit('2950617012345')).toBe(0);
  expect(isValidEgyptianId('29506170123450')).toBe(true);
  expect(isValidEgyptianId('29506170123451')).toBe(false);
});

test('rejects anything but 14 digits', () => {
  expect(isValidEgyptianId('2980617011234')).toBe(false);
  expect(isValidEgyptianId('298061701123466')).toBe(false);
  expect(isValidEgyptianId('2980617011234x')).toBe(false);
  expect(() => checkDigit('12')).toThrow();
});
