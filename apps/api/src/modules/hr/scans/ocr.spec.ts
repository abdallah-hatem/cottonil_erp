import { EventEmitter } from 'node:events';
import type { Worker } from 'node:worker_threads';
import sharp from 'sharp';
import type { Suggestion } from '@cottonil/shared';
import { cardImage } from '../../../../test/id-card-images';
import { isValidEgyptianId } from './domain/egyptian-id.pure';
import { frontCardFields, suggest } from './domain/fields.pure';
import { recognizeImage, maxBytes, readWorker } from './ocr';

// Synthetic, check-digit-valid IDs only (never a real card): both encode 1998-06-17
// and differ in their last two digits.
const ID_A = '29806170112346';
const ID_B = '29806170112354';
// Encodes 1995-06-17; drawn on the synthetic card images.
const CARD_ID = '29506170123051';
const arabic = (digits: string) =>
  digits.replace(/\d/g, (d) => String.fromCharCode(0x660 + Number(d)));
const values = (fields: Suggestion[]) => fields.map((f) => f.value);

test('normalizes Egyptian ID and day-first date digits', () => {
  expect(
    suggest(`الاسم: مريم حسن علي\nالرقم القومي: ${arabic(ID_A)}\nتاريخ الميلاد: ١٧/٠٦/١٩٩٨`),
  ).toEqual([
    { field: 'fullName', value: 'مريم حسن علي', needsReview: true },
    { field: 'nationalId', value: ID_A, needsReview: true },
    { field: 'birthDate', value: '1998-06-17', needsReview: true },
  ]);
});

test('leaves invalid, unrelated, and missing fields blank', () => {
  expect(
    suggest('Name: 1234\nDOB: 2025-02-29\nIssued: 2020-01-31\n012345678901234').every(
      (f) => f.value === null,
    ),
  ).toBe(true);
});

test('rejects oversized files and MIME spoofing before OCR', async () => {
  await expect(recognizeImage(Buffer.alloc(maxBytes + 1), 'image/jpeg')).rejects.toMatchObject({
    status: 413,
  });
  await expect(recognizeImage(Buffer.from('<svg/>'), 'image/png')).rejects.toMatchObject({
    status: 415,
  });
});

test.each([ID_A, ID_B])(
  'reads changed digits from a synthetic image using local models (%s)',
  async (id) => {
    const img = await sharp(
      Buffer.from(`<svg width="1300" height="340" xmlns="http://www.w3.org/2000/svg">
    <rect width="100%" height="100%" fill="white"/>
    <g font-size="64" font-family="Arial,sans-serif">
    <text x="65" y="90">Name: Sara Adel</text>
    <text x="65" y="185">National ID: ${id}</text>
    <text x="65" y="280">DOB: 1998-06-17</text></g>
    </svg>`),
    )
      .png()
      .toBuffer();
    expect(values(await recognizeImage(img, 'image/png'))).toEqual(['Sara Adel', id, '1998-06-17']);
  },
);

test.each([
  'Birth certificate issued 2026-12-01\nDOB: 1998-06-17',
  'شهادة ميلاد ٢٠٢٦-١٢-٠١\nتاريخ الميلاد: ١٧/٠٦/١٩٩٨',
  'Birth certificate 123\nDate of birth: 17/06/1998',
])('ignores issue dates and document numbers before a birth date: %s', (text) => {
  expect(suggest(text).find((item) => item.field === 'birthDate')?.value).toBe('1998-06-17');
});

test.each([
  `Father ID: ${ID_B}\nChild ID: ${ID_A}`,
  `Child’s National ID: ${ID_A}\nMother ID: ${ID_B}`,
  `الرقم القومي للأب: ${arabic(ID_B)}\nالرقم القومي للمولود: ${arabic(ID_A)}`,
  `الرقم القومي للطفلة: ${arabic(ID_A)}\nالرقم القومي للأم: ${arabic(ID_B)}`,
])('selects only the identified child on a certificate %s', (text) => {
  expect(suggest(text, 'birthCertificate')).toContainEqual({
    field: 'nationalId',
    value: ID_A,
    needsReview: true,
  });
});

test.each([
  `Father ID: ${ID_B}`,
  `National ID: ${ID_B}\nNational ID: ${ID_A}`,
  `الرقم القومي للأم: ${arabic(ID_B)}`,
  `Child ID: ${ID_A}\nChild ID: ${ID_B}`,
  `Child ID: ${ID_A} Mother ID: ${ID_B}`,
])('leaves ambiguous or unrelated IDs blank %s', (text) => {
  expect(suggest(text, 'birthCertificate')).toContainEqual({
    field: 'nationalId',
    value: null,
    needsReview: true,
  });
});

test('an ID card label is insufficient on a certificate', () => {
  const text = `National ID: ${ID_A}`;
  expect(suggest(text, 'nationalId')[1].value).toBe(ID_A);
  expect(suggest(text, 'birthCertificate')[1].value).toBeNull();
  expect(suggest(text + `\nNational ID: ${ID_B}`, 'nationalId')[1].value).toBeNull();
});

test('extracts unlabeled real Egyptian national ID layout and decodes DOB from valid 14-digit ID', () => {
  const cardText = [
    'جمهورية مصر العربية',
    'بطاقة تحقيق الشخصية',
    'يوسف',
    'محمود حسن علي',
    '١٤ شارع النيل - الجيزة',
    arabic('29806140104527'),
  ].join('\n');
  expect(suggest(cardText, 'nationalId')).toEqual([
    { field: 'fullName', value: 'يوسف محمود حسن علي', needsReview: true },
    { field: 'nationalId', value: '29806140104527', needsReview: true },
    { field: 'birthDate', value: '1998-06-14', needsReview: true },
  ]);
  // Same unlabeled text on a birth certificate must NOT autofill nationalId (requires explicit child label).
  expect(suggest(cardText, 'birthCertificate')).toContainEqual({
    field: 'nationalId',
    value: null,
    needsReview: true,
  });
});

test('rejects invalid Egyptian national IDs (bad century, date or governorate) when unlabeled', () => {
  expect(suggest('19806140104521\n29802300104521\n29806149904521', 'nationalId')).toEqual([
    { field: 'fullName', value: null, needsReview: true },
    { field: 'nationalId', value: null, needsReview: true },
    { field: 'birthDate', value: null, needsReview: true },
  ]);
});

test('a stalled OCR startup is terminated and a follow-up worker can finish', async () => {
  jest.useFakeTimers();
  try {
    const worker = Object.assign(new EventEmitter(), { terminate: jest.fn().mockResolvedValue(0) });
    const rejection = expect(readWorker(worker as unknown as Worker)).rejects.toMatchObject({
      status: 422,
    });
    await jest.advanceTimersByTimeAsync(30_000);
    await rejection;
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    const next = Object.assign(new EventEmitter(), { terminate: jest.fn().mockResolvedValue(0) });
    const read = readWorker(next as unknown as Worker);
    next.emit('message', 'Name: Sara Adel');
    await expect(read).resolves.toBe('Name: Sara Adel');
    expect(next.terminate).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});

// ── Card photos (Task 2): the glyph reader on the printed digits ─────────────

test('front, ID and printed date agree: name + ID + date', async () => {
  const img = await cardImage({ id: CARD_ID, date: '1995/06/17', name: 'Sara Adel' });
  expect(await recognizeImage(img, 'image/png', 'nationalId')).toEqual([
    { field: 'fullName', value: 'Sara Adel', needsReview: true },
    { field: 'nationalId', value: CARD_ID, needsReview: true },
    { field: 'birthDate', value: '1995-06-17', needsReview: true },
  ]);
});

test('front, printed date unreadable: date decoded from ID, needsReview: true', async () => {
  const img = await cardImage({ id: CARD_ID, name: 'Sara Adel' });
  expect(await recognizeImage(img, 'image/png', 'nationalId')).toEqual([
    { field: 'fullName', value: 'Sara Adel', needsReview: true },
    { field: 'nationalId', value: CARD_ID, needsReview: true },
    { field: 'birthDate', value: '1995-06-17', needsReview: true },
  ]);
});

test('front, ID fails the check, printed date readable: ID null, printed date suggested', async () => {
  const img = await cardImage({ id: '29506170123052', date: '1995/06/17', name: 'Sara Adel' });
  expect(values(await recognizeImage(img, 'image/png', 'nationalId'))).toEqual([
    'Sara Adel',
    null,
    '1995-06-17',
  ]);
});

test('every suggested field: needsReview: true', () => {
  const results = [
    suggest(`Name: Sara Adel\nNational ID: ${ID_A}\nDOB: 1998-06-17`),
    suggest(`Child ID: ${ID_A}\nDOB: 1998-06-17`, 'birthCertificate'),
    frontCardFields(suggest('Name: Sara Adel'), { nationalId: CARD_ID, printedBirthDate: null }),
    frontCardFields([], { nationalId: CARD_ID, printedBirthDate: '1995-06-18' }),
  ];
  for (const fields of results) {
    expect(fields.map((f) => f.field)).toEqual(['fullName', 'nationalId', 'birthDate']);
    expect(fields.every((f) => f.needsReview)).toBe(true);
  }
});

test('front, printed date ≠ ID date: ID kept, date null', async () => {
  const img = await cardImage({ id: CARD_ID, date: '1995/06/18', name: 'Sara Adel' });
  expect(values(await recognizeImage(img, 'image/png', 'nationalId'))).toEqual([
    'Sara Adel',
    CARD_ID,
    null,
  ]);
});

test('back: ID only; name and date null (not even the ID-encoded date); Tesseract not run', async () => {
  // Tesseract runs in a worker thread; the back must never start one.
  const threads = require('node:worker_threads') as typeof import('node:worker_threads');
  const spawn = jest.spyOn(threads, 'Worker');
  try {
    // A labeled name on the image must not be read from the back either.
    const img = await cardImage({ side: 'back', id: CARD_ID, name: 'Sara Adel' });
    expect(await recognizeImage(img, 'image/png', 'nationalIdBack')).toEqual([
      { field: 'fullName', value: null, needsReview: true },
      { field: 'nationalId', value: CARD_ID, needsReview: true },
      { field: 'birthDate', value: null, needsReview: true },
    ]);
    expect(spawn).not.toHaveBeenCalled();
  } finally {
    spawn.mockRestore();
  }
});

test('back with no readable ID: 422 UNREADABLE_IMAGE (no field read)', async () => {
  for (const img of [
    await cardImage({ side: 'back' }),
    await cardImage({ side: 'back', id: '29506170123052' }),
  ]) {
    await expect(recognizeImage(img, 'image/png', 'nationalIdBack')).rejects.toMatchObject({
      status: 422,
      message: 'UNREADABLE_IMAGE',
    });
  }
});

test('front where only the name reads: name only', async () => {
  const img = await cardImage({ name: 'Sara Adel' });
  expect(values(await recognizeImage(img, 'image/png', 'nationalId'))).toEqual([
    'Sara Adel',
    null,
    null,
  ]);
});

test('text-found standalone ID failing the check digit: not suggested', () => {
  const card = 'جمهورية مصر العربية\nبطاقة تحقيق الشخصية\n';
  expect(suggest(card + '29806170112342')[1].value).toBeNull();
  expect(suggest(card + ID_A)[1].value).toBe(ID_A);
  // Nor does it fill a field the glyph reader left empty.
  const fromText: Suggestion[] = [
    { field: 'nationalId', value: '29806170112342', needsReview: true },
  ];
  expect(
    frontCardFields(fromText, { nationalId: null, printedBirthDate: null })[1].value,
  ).toBeNull();
});

test('labeled ID on a card failing the check digit: not suggested', () => {
  expect(suggest('National ID: 29806170112342')[1].value).toBeNull();
  expect(suggest(`الرقم القومي: ${arabic('29806170112342')}`)[1].value).toBeNull();
  // A failing labeled ID makes the label ambiguous rather than picking another line.
  expect(suggest(`National ID: 29806170112342\nNational ID: ${ID_A}`)[1].value).toBeNull();
});

test('child-labeled ID on a certificate failing the check digit: not suggested; other certificate rules unchanged', () => {
  expect(
    suggest('Name: Sara Adel\nChild ID: 29806170112342\nDOB: 1998-06-17', 'birthCertificate'),
  ).toEqual([
    { field: 'fullName', value: 'Sara Adel', needsReview: true },
    { field: 'nationalId', value: null, needsReview: true },
    { field: 'birthDate', value: '1998-06-17', needsReview: true },
  ]);
  expect(suggest(`Father ID: ${ID_B}`, 'birthCertificate')[1].value).toBeNull();
});

test('existing tests using 01234567890123: moved to valid synthetic IDs', () => {
  expect(isValidEgyptianId('01234567890123')).toBe(false);
  expect(isValidEgyptianId('01234567890124')).toBe(false);
  for (const id of [ID_A, ID_B, CARD_ID, '29806140104527']) {
    expect(isValidEgyptianId(id)).toBe(true);
  }
});

test('card image outside the ratio 1.3–1.95: glyph reader skipped, no throw', async () => {
  // The same card drawn 2:1: the digits are where the bands would look, but unread.
  const img = await cardImage({
    id: CARD_ID,
    date: '1995/06/17',
    name: 'Sara Adel',
    width: 2000,
    height: 1000,
  });
  expect(values(await recognizeImage(img, 'image/png', 'nationalId'))).toEqual([
    'Sara Adel',
    null,
    null,
  ]);
  await expect(
    recognizeImage(
      await cardImage({ side: 'back', id: CARD_ID, width: 2000, height: 1000 }),
      'image/png',
      'nationalIdBack',
    ),
  ).rejects.toMatchObject({ status: 422 });
});

test('birth certificate: unchanged apart from the check digit', () => {
  const text = `Name: Sara Adel\nChild ID: ${ID_A}\nDOB: 1998-06-18`;
  // No card rule here: a printed date that differs from the ID's is still suggested.
  expect(values(suggest(text, 'birthCertificate'))).toEqual(['Sara Adel', ID_A, '1998-06-18']);
  expect(values(suggest(text.replace(ID_A, '29806170112342'), 'birthCertificate'))).toEqual([
    'Sara Adel',
    null,
    '1998-06-18',
  ]);
});

test('text-found values fill only fields the glyph reader left empty', () => {
  const text = suggest(`National ID: ${ID_A}\nDOB: 1998-06-17`);
  expect(values(frontCardFields(text, { nationalId: null, printedBirthDate: null }))).toEqual([
    null,
    ID_A,
    '1998-06-17',
  ]);
  // The glyph reader's ID wins; the text date then disagrees with it.
  expect(values(frontCardFields(text, { nationalId: CARD_ID, printedBirthDate: null }))).toEqual([
    null,
    CARD_ID,
    null,
  ]);
});
