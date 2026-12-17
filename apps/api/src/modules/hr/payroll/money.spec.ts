import {
  deleteAcrossComma,
  formatAmount,
  formatMoney,
  groupedEdit,
  parseMoney,
} from '@cottonil/shared';

test('parseMoney reads the §3 worked amounts as integer piastres', () => {
  expect(parseMoney('8,000.00')).toBe(800000);
  expect(parseMoney('300')).toBe(30000);
  expect(parseMoney('125.5')).toBe(12550);
});

test('parseMoney reads Arabic keyboard digits with either decimal separator', () => {
  expect(parseMoney('٣٠٠٫٥')).toBe(30050);
  expect(parseMoney('٣٠٠.٥')).toBe(30050);
  expect(parseMoney('۳۰۰٫۵')).toBe(30050);
  expect(parseMoney('٨٬٠٠٠٫٠٠')).toBe(800000);
});

test('parseMoney refuses negatives, a third decimal, a second dot, blanks and letters', () => {
  for (const text of ['-1', '0.555', '1.2.3', '', '  ', 'abc']) {
    expect(parseMoney(text)).toBeNull();
  }
});

test('parseMoney accepts zero', () => {
  expect(parseMoney('0')).toBe(0);
  expect(parseMoney('0.00')).toBe(0);
});

test('parseMoney stops at the safe-integer limit', () => {
  expect(parseMoney('90071992547409.91')).toBe(Number.MAX_SAFE_INTEGER);
  expect(parseMoney('90071992547409.92')).toBeNull();
});

test('formatMoney labels the amount per language with Western digits', () => {
  expect(formatMoney(837450, 'en')).toBe('EGP 8,374.50');
  expect(formatMoney(837450, 'ar')).toBe('8,374.50 ج.م');
  expect(formatAmount(837450)).toBe('8,374.50');
});

test('formatMoney keeps the minus before the figure and never clamps', () => {
  expect(formatMoney(-1, 'en')).toBe('EGP -0.01');
  expect(formatMoney(-1, 'ar')).toBe('-0.01 ج.م');
  expect(formatMoney(800000, 'en')).toBe('EGP 8,000.00');
});

test('formatMoney shows the safe-integer limit exactly, without float rounding', () => {
  expect(formatMoney(Number.MAX_SAFE_INTEGER, 'en')).toBe('EGP 90,071,992,547,409.91');
});

test('groupedEdit groups while typing, refuses a third decimal and strips a minus', () => {
  expect(groupedEdit('30000', 5)).toEqual({ text: '30,000', caret: 6 });
  expect(groupedEdit('1.234', 5)).toBeNull();
  expect(groupedEdit('1.2.', 4)).toBeNull();
  expect(groupedEdit('-5', 2)).toEqual({ text: '5', caret: 1 });
});

test('groupedEdit reads Arabic-Indic and Persian digits, ٫ as the dot and ٬ as grouping', () => {
  expect(groupedEdit('٣٠٠٠٠', 5)).toEqual({ text: '30,000', caret: 6 });
  expect(groupedEdit('۳۰۰۰۰', 5)).toEqual({ text: '30,000', caret: 6 });
  expect(groupedEdit('١٢٫٥', 4)).toEqual({ text: '12.5', caret: 4 });
  expect(groupedEdit('3٬0000', 6)).toEqual({ text: '30,000', caret: 6 });
});

test('deleteAcrossComma removes the digit before the comma on Backspace', () => {
  expect(deleteAcrossComma('30,000', 3, 3, 'Backspace')).toEqual({ value: '3,000', caret: 1 });
});
