import sharp from 'sharp';
import { suggest } from './domain/fields.pure';
import { recognizeImage, maxBytes } from './ocr';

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
