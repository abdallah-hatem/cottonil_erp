import { isValidEgyptianId } from '@cottonil/shared';
import {
  certificateFields,
  certificateLayout,
  dateInWords,
  lastName,
  type PageLine,
} from './certificate.pure';
import { agreedExpiry, readExpiryDate, readNationalIdNumber } from './id-digits.pure';
import TEMPLATES from './id-digit-templates.json';

// Made-up people and check-digit-valid synthetic IDs only.
const TODAY = '2026-12-27';
const CHILD_ID = '30108220101231';
const page = (...texts: string[]): PageLine[] =>
  texts.map((text, i) => ({ text, top: i * 100, bottom: i * 100 + 50 }));
const values = (lines: PageLine[], id: string | null = null) => {
  const layout = certificateLayout(lines, TODAY);
  // Name, number and birth date; the mother's name has tests of its own.
  return (
    layout &&
    certificateFields(layout, id, TODAY)
      .filter((f) => f.field !== 'motherName')
      .map((f) => f.value)
  );
};
const motherOf = (...texts: string[]) => certificateLayout(page(...texts), TODAY)?.motherName;

const top = ['صورة قيد الميلاد', 'الرقم القومي ٣٠١', 'بيانات المولود'];
const child = [
  'كريم',
  'الجنسية: مصر الديانة: مسلم',
  'محل الميلاد: القاهرة / المعادي النوع: ذكر',
  'تاريخ الميلاد: اثنان وعشرون من أغسطس',
  'عام ألفان و واحد',
];
const father = [
  'بيانات الأب',
  'سامي فؤاد حسن رزق',
  'الديانة: مسلم الرقم القومي: ٢٧٠',
  'الجنسية: مصر',
];
const mother = [
  'بيانات الأم',
  'هالة منير صادق',
  'الديانة: مسلمة الرقم القومي: ٢٧٤',
  'الجنسية: مصر',
];

describe('computer-printed birth certificate', () => {
  test('first name + father’s full name, the number, and the date in words', () => {
    expect(values(page(...top, ...child, ...father, ...mother), CHILD_ID)).toEqual([
      'كريم سامي فؤاد حسن رزق',
      CHILD_ID,
      '2001-08-22',
    ]);
  });

  test('the number is only looked for above the child’s details, never by the parents’', () => {
    const lines = page(...top, ...child, ...father, ...mother);
    const layout = certificateLayout(lines, TODAY)!;
    expect(layout.childTop).toBe(lines[4].top);
    expect(layout.childTop).toBeLessThan(lines.find((l) => l.text.startsWith('بيانات الأب'))!.top);
  });

  test('a photo without the child’s part is not read: a parent is never taken for the child', () => {
    expect(certificateLayout(page(...father, ...mother), TODAY)).toBeNull();
    // Cut between the child's status row and the birth rows.
    expect(certificateLayout(page(...child.slice(2), ...father, ...mother), TODAY)).toBeNull();
  });

  test('misread labels and stray edge marks still place the rows', () => {
    const noisy = page(
      '| بيانات المولود',
      'َ كريم |',
      'الجنسية؛ محصر الديلنة: مهلم ا',
      '| تاريخ الميلاده: اثنان وعشرون من أغسطس ا',
      '|',
      'i عام ألفان و واحد ا',
      '= الأب',
      '| سامي فؤاد حسن رزق 1',
      '1 الديانة: مسلم الرقم القومي: Teed',
    );
    expect(values(noisy)).toEqual(['كريم سامي فؤاد حسن رزق', null, '2001-08-22']);
  });

  test('a name line with a misread word is left empty, with its strip to read again', () => {
    const lines = page(...top, ...child, 'بيانات الأب', 'سامي فؤاد Boy رزق', father[2]);
    const layout = certificateLayout(lines, TODAY)!;
    expect(layout.fatherName).toBeNull();
    expect(layout.gaps.fatherName).toEqual({ top: lines[9].top - 10, bottom: lines[10].top });
    expect(certificateFields(layout, null)[0].value).toBeNull();
    expect(lastName(page('بيانات الأب', 'سامي فؤاد حسن رزق'), 2)).toBe('سامي فؤاد حسن رزق');
    expect(lastName(page('بيانات الأب'), 2)).toBeNull();
  });

  test('printed date ≠ the number’s date: neither is offered; unreadable: the number’s date', () => {
    const other = child.map((l) => l.replace('اثنان وعشرون', 'ثلاثة وعشرون'));
    expect(values(page(...top, ...other, ...father), CHILD_ID)!.slice(1)).toEqual([null, null]);
    const unread = child.map((l) => l.replace('اثنان وعشرون', 'اثنان وعش'));
    expect(values(page(...top, ...unread, ...father), CHILD_ID)![2]).toBe('2001-08-22');
  });

  test('a misread number that passes the check digit but is born in the future is not offered', () => {
    const future = '38511093300635';
    expect(isValidEgyptianId(future)).toBe(true);
    expect(values(page(...top, ...child, ...father), future)!.slice(1)).toEqual([
      null,
      '2001-08-22',
    ]);
    const unread = child.map((l) => l.replace('اثنان وعشرون', 'اثنان وعش'));
    expect(values(page(...top, ...unread, ...father), future)!.slice(1)).toEqual([null, null]);
  });

  test('the child’s status row skipped by the reader: placed by the section’s heading', () => {
    const skipped = [child[0], ...child.slice(2)];
    expect(values(page(...top, ...skipped, ...father), CHILD_ID)).toEqual([
      'كريم سامي فؤاد حسن رزق',
      CHILD_ID,
      '2001-08-22',
    ]);
  });

  test('the mother’s name comes from her own part, never from the father’s', () => {
    expect(motherOf(...top, ...child, ...father, ...mother)).toBe('هالة منير صادق');
    // Her heading misread, or the father's second status row skipped by the reader.
    expect(motherOf(...top, ...child, ...father, 'بنت الم', ...mother.slice(1))).toBe(
      'هالة منير صادق',
    );
    expect(motherOf(...top, ...child, ...father.slice(0, 3), ...mother)).toBe('هالة منير صادق');
    expect(motherOf(...top, ...child, ...father, ...mother.slice(1))).toBe('هالة منير صادق');
    // A line split off inside the father's part is not her name, whether hers follows or not.
    for (const stray of ['الرقم القومي', 'سامي فؤاد حسن']) {
      const split = [father[0], father[1], father[2], stray, father[3]];
      expect(motherOf(...top, ...child, ...split)).toBeNull();
      expect(motherOf(...top, ...child, ...split, ...mother)).toBe('هالة منير صادق');
    }
    // Her part is cut off, or her name has a misread word: left for HR.
    expect(motherOf(...top, ...child, ...father)).toBeNull();
    expect(motherOf(...top, ...child, ...father, mother[0], 'هالة Boy صادق', mother[2])).toBeNull();
  });

  test('other documents are not taken for one', () => {
    expect(certificateLayout(page('Name: Sara Adel', 'DOB: 1998-06-17'), TODAY)).toBeNull();
    expect(certificateLayout([], TODAY)).toBeNull();
  });
});

describe('birth date in words', () => {
  test.each([
    ['تاريخ الميلاد: خمسة من فبراير عام ألفان و ثلاثة', '2003-02-05'],
    ['تاريخ الميلاد: أربعة عشر من يوليو عام ألف و تسعمائة و تسعة و تسعون', '1999-07-14'],
    ['تاريخ الميلاد: أول من يونيه عام الف وتسعمائه وثمانين', '1980-06-01'],
    // The print runs words together.
    ['تاريخ الميلاد:احدوثلاثونمنمايو عامالفوتسعمائهوسبعهوسبعون', '1977-05-31'],
    ['تاريخ الميلاد: عشرة من أكتوبر عام ألفان', '2000-10-10'],
    ['تاريخ الميلاد: الثاني من مايو عام ألفان', null],
    ['تاريخ الميلاد: ثلاثون من فبراير عام ألفان', null],
    ['تاريخ الميلاد: خمسة من فبراير', null],
    ['تاريخ الميلاد: خمسة من فبراير عام ألفان و خمسون', null],
  ])('%s', (text, date) => expect(dateInWords([text], TODAY)).toBe(date));
});

describe('the printed number', () => {
  // Each digit drawn from its own reference shape, so no Arabic font is needed.
  const drawn = (digits: string) => {
    const width = 1400;
    const height = 200;
    const data = new Uint8Array(width * height * 4).fill(255);
    [...digits].forEach((digit, i) => {
      if (digit === '/') {
        for (let y = 70; y < 130; y++)
          data.fill(0, (y * width + 100 + i * 80) * 4, (y * width + 108 + i * 80) * 4);
        return;
      }
      const { v, aspect, relH } = TEMPLATES.templates.find((t) => t.digit === Number(digit))!;
      const h = Math.round(60 * relH);
      const w = Math.max(2, Math.round(h / aspect));
      const [left, first] = [100 + i * 80, 70 + Math.round((60 - h) / 2)];
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          if (v[Math.floor((y / h) * 12) * 12 + Math.floor((x / w) * 12)] > 0.5)
            data.fill(
              0,
              ((first + y) * width + left + x) * 4,
              ((first + y) * width + left + x) * 4 + 3,
            );
    });
    return { width, height, data };
  };

  test('a valid number is read; one failing the check digit is not offered', () => {
    expect(isValidEgyptianId(CHILD_ID)).toBe(true);
    expect(readNationalIdNumber(drawn(CHILD_ID))?.id).toBe(CHILD_ID);
    expect(readNationalIdNumber(drawn(CHILD_ID.slice(0, 13) + '2'))).toBeNull();
  });

  test('the card’s expiry date is read; one that is no real date is not offered', () => {
    expect(readExpiryDate(drawn('2031/08/24'))).toBe('2031-08-24');
    expect(readExpiryDate(drawn('20310824'))).toBeNull();
    expect(readExpiryDate(drawn('2031/18/24'))).not.toBe('2031-18-24');
  });

  test('an expiry date is offered only when its readings agree, within ten years of today', () => {
    const on = new Date(TODAY);
    expect(agreedExpiry(['2031-08-24', null, '2031-08-24'], on)).toBe('2031-08-24');
    expect(agreedExpiry(['2031-08-24', '2032-08-24', '2031-08-24'], on)).toBeNull();
    expect(agreedExpiry([null, null, null], on)).toBeNull();
    expect(agreedExpiry(['2016-12-27'], on)).toBe('2016-12-27');
    expect(agreedExpiry(['2016-12-26'], on)).toBeNull();
    expect(agreedExpiry(['2036-12-27'], on)).toBe('2036-12-27');
    expect(agreedExpiry(['2036-12-28'], on)).toBeNull();
  });

  test('a strip full of marks is skipped, so it cannot hold up the API', () => {
    const width = 1800;
    const data = new Uint8Array(width * 800 * 4).fill(255);
    for (let y = 0; y < 800; y++)
      for (let x = 0; x < width; x++)
        if (x % 12 < 7 && y % 14 < 10) data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
    const started = performance.now();
    expect(readNationalIdNumber({ width, height: 800, data })).toBeNull();
    expect(performance.now() - started).toBeLessThan(5000);
  });
});
