import {
  deleteAcrossComma,
  formatAmount,
  formatMoney,
  groupedEdit,
  parseMoney,
  pastableMoney,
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
  expect(groupedEdit('3٬000', 5)).toEqual({ text: '3,000', caret: 5 });
});

test('parseMoney accepts commas only in valid thousands positions', () => {
  expect(parseMoney('125,5')).toBeNull();
  expect(parseMoney('1,50')).toBeNull();
  expect(parseMoney('1,000.50')).toBe(100050);
  expect(parseMoney('12,345,678')).toBe(1234567800);
  expect(parseMoney('1,0000')).toBeNull();
  expect(parseMoney('8.000,00')).toBeNull();
  expect(parseMoney('١٢٥،٥')).toBeNull();
});

test('groupedEdit refuses a typed comma out of place instead of regrouping it', () => {
  // A comma typed after `125`, and `125,5` / `1,50` entered whole.
  expect(groupedEdit('125,', 4, '125')).toBeNull();
  expect(groupedEdit('125,', 4)).toBeNull();
  expect(groupedEdit('125,5', 5)).toBeNull();
  expect(groupedEdit('1,50', 4)).toBeNull();
  expect(groupedEdit('8.000,00', 8)).toBeNull();
  expect(groupedEdit('١٢٥،', 4, '125')).toBeNull();
  // The field's own commas still shift when a digit is typed or removed.
  expect(groupedEdit('30,0000', 7, '30,000')).toEqual({ text: '300,000', caret: 7 });
  expect(groupedEdit('1,25', 4, '1,250')).toEqual({ text: '125', caret: 3 });
  expect(groupedEdit('1,000.50', 8)).toEqual({ text: '1,000.50', caret: 8 });
});

test('pastableMoney refuses pasted or dropped text with a misplaced comma, like parseMoney', () => {
  expect(pastableMoney('1,250.00')).toBe(true);
  expect(pastableMoney('12,345,678')).toBe(true);
  expect(pastableMoney('8000')).toBe(true);
  for (const text of ['125,5', '1,50', '1,0000', '8.000,00', '١٢٥،٥', '-5', '12abc', ',']) {
    expect(pastableMoney(text)).toBe(false);
  }
});

test('deleteAcrossComma removes the digit before the comma on Backspace', () => {
  expect(deleteAcrossComma('30,000', 3, 3, 'Backspace')).toEqual({ value: '3,000', caret: 1 });
});
