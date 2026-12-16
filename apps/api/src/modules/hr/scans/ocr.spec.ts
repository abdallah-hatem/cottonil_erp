import { EventEmitter } from 'node:events';
import type { Worker } from 'node:worker_threads';
import sharp from 'sharp';
import { suggest } from './domain/fields.pure';
import { recognizeImage, maxBytes, readWorker } from './ocr';

test('normalizes Egyptian ID and day-first date digits', () => {
  expect(
    suggest('الاسم: مريم حسن علي\nالرقم القومي: ٠١٢٣٤٥٦٧٨٩٠١٢٣\nتاريخ الميلاد: ١٧/٠٦/١٩٩٨'),
  ).toEqual([
    { field: 'fullName', value: 'مريم حسن علي', needsReview: true },
    { field: 'nationalId', value: '01234567890123', needsReview: true },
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

test.each(['01234567890123', '01234567890124'])(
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
    expect((await recognizeImage(img, 'image/png')).map((f) => f.value)).toEqual([
      'Sara Adel',
      id,
      '1998-06-17',
    ]);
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
  'Father ID: 01234567890124\nChild ID: 01234567890123',
  'Child’s National ID: 01234567890123\nMother ID: 01234567890124',
  'الرقم القومي للأب: ٠١٢٣٤٥٦٧٨٩٠١٢٤\nالرقم القومي للمولود: ٠١٢٣٤٥٦٧٨٩٠١٢٣',
  'الرقم القومي للطفلة: ٠١٢٣٤٥٦٧٨٩٠١٢٣\nالرقم القومي للأم: ٠١٢٣٤٥٦٧٨٩٠١٢٤',
])('selects only the identified child on a certificate %s', (text) => {
  expect(suggest(text, 'birthCertificate')).toContainEqual({
    field: 'nationalId',
    value: '01234567890123',
    needsReview: true,
  });
});

test.each([
  'Father ID: 01234567890124',
  'National ID: 01234567890124\nNational ID: 01234567890123',
  'الرقم القومي للأم: ٠١٢٣٤٥٦٧٨٩٠١٢٤',
  'Child ID: 01234567890123\nChild ID: 01234567890124',
  'Child ID: 01234567890123 Mother ID: 01234567890124',
])('leaves ambiguous or unrelated IDs blank %s', (text) => {
  expect(suggest(text, 'birthCertificate')).toContainEqual({
    field: 'nationalId',
    value: null,
    needsReview: true,
  });
});

test('an ID card label is insufficient on a certificate', () => {
  const text = 'National ID: 01234567890123';
  expect(suggest(text, 'nationalId')[1].value).toBe('01234567890123');
  expect(suggest(text, 'birthCertificate')[1].value).toBeNull();
  expect(suggest(text + '\nNational ID: 01234567890124', 'nationalId')[1].value).toBeNull();
});

test('extracts unlabeled real Egyptian national ID layout and decodes DOB from valid 14-digit ID', () => {
  const cardText = [
    'جمهورية مصر العربية',
    'بطاقة تحقيق الشخصية',
    'يوسف',
    'محمود حسن علي',
    '١٤ شارع النيل - الجيزة',
    '٢٩٨٠٦١٤٠١٠٤٥٢١',
  ].join('\n');
  expect(suggest(cardText, 'nationalId')).toEqual([
    { field: 'fullName', value: 'يوسف محمود حسن علي', needsReview: true },
    { field: 'nationalId', value: '29806140104521', needsReview: true },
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
