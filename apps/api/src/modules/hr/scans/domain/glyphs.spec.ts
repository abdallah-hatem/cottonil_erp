import { bandOf } from '../../../../../test/id-card-images';
import { checkDigit } from './egyptian-id.pure';
import {
  classify,
  featuresOf,
  glyphsOf,
  maxGlyphsPerBand,
  readDateBand,
  readIdBand,
  type GlyphFeatures,
} from './glyphs.pure';

// Synthetic IDs only, drawn as Arabic-Indic digit shapes (see test/id-card-images.ts).
const ID = '29506170123051';
const OTHER_ID = '29506170123450';

// The class of the glyph(s) drawn between two ١ that set the digit height.
async function classOf(symbol: string) {
  const glyphs = glyphsOf(await bandOf('1' + symbol + '1'));
  const digitHeight = glyphs[0].y1 - glyphs[0].y0 + 1;
  return glyphs.slice(1, -1).map((glyph) => classify(featuresOf(glyph, digitHeight)));
}

test('glyph band with 14 clean digits: that ID', async () => {
  expect(readIdBand(await bandOf(ID))).toBe(ID);
  expect(readIdBand(await bandOf(OTHER_ID))).toBe(OTHER_ID);
});

test('band with noise blobs (seal) around 14 digits: the one valid sequence', async () => {
  expect(readIdBand(await bandOf(ID, { noise: true }))).toBe(ID);
  // Extra glyphs before and after the number are not part of it.
  expect(readIdBand(await bandOf('5' + OTHER_ID + '21', { noise: true }))).toBe(OTHER_ID);
});

test('two valid readings (ambiguous glyph): null', async () => {
  // Digits 5 and 11 share a weight, so swapping ٤ and ٦ between them keeps the
  // check digit: both readings are valid IDs.
  const check = checkDigit('2950417012645');
  expect(checkDigit('2950617012445')).toBe(check);
  expect(readIdBand(await bandOf('2950417012645' + check))).toBe('2950417012645' + check);
  expect(readIdBand(await bandOf('2950?17012?45' + check))).toBeNull();
});

test('no valid reading: null', async () => {
  expect(readIdBand(await bandOf('29506170123052'))).toBeNull();
  expect(readIdBand(await bandOf('2950617012'))).toBeNull();
});

test('٠ dot vs noise speck: dots are sized relative to digit height and sit on the digit row', async () => {
  const dot: GlyphFeatures = {
    relHeight: 0.4,
    aspect: 0.7,
    fill: 0.65,
    topRuns: 1,
    middleRuns: 1,
    bottomRuns: 1,
    holes: 0,
    holeY: 0,
    slant: 0,
    topSpan: 0.5,
    bottomSpan: 0.5,
  };
  expect(classify(dot)).toEqual(['0']);
  expect(classify({ ...dot, relHeight: 0.1 })).toEqual(['noise']);
  // Specks between the digits are skipped; dot-sized blobs above the row are not on it.
  const offRow = [120, 340, 560]
    .map((x) => `<ellipse cx="${x}" cy="22" rx="8" ry="11" fill="#111"/>`)
    .join('');
  expect(readIdBand(await bandOf(ID, { noise: true, extraSvg: offRow }))).toBe(ID);
});

test.each([
  ['2', '3'],
  ['7', '8'],
  ['5', '9'],
])('٢/٣, ٧/٨, ٥/٩ shapes: each classified by its feature (%s/%s)', async (a, b) => {
  expect(await classOf(a)).toEqual([[a]]);
  expect(await classOf(b)).toEqual([[b]]);
});

test.each([...'0146/'])('the other digit shapes and the separator classify: %s', async (symbol) => {
  expect(await classOf(symbol)).toEqual([[symbol]]);
});

test('synthetic date band 1995/06/17: 1995-06-17', async () => {
  expect(readDateBand(await bandOf('1995/06/17'))).toBe('1995-06-17');
  expect(readDateBand(await bandOf('2000/12/31', { noise: true }))).toBe('2000-12-31');
});

test('date with impossible day: null', async () => {
  expect(readDateBand(await bandOf('1995/02/30'))).toBeNull();
  expect(readDateBand(await bandOf('1995/13/01'))).toBeNull();
});

test('empty or all-white band: null, no throw', () => {
  const flat = (value: number, width = 300, height = 160) => ({
    data: new Uint8Array(width * height).fill(value),
    width,
    height,
  });
  for (const band of [flat(255), flat(0), flat(128), flat(255, 0, 0), flat(255, 1, 1)]) {
    expect(readIdBand(band)).toBeNull();
    expect(readDateBand(band)).toBeNull();
  }
  expect(readIdBand({ data: new Uint8Array(0), width: 300, height: 160 })).toBeNull();
});

test('a band of texture (hundreds of glyphs) reads nothing and stays fast', () => {
  // 1-pixel vertical stripes: every other column is a separate glyph.
  const width = 1111,
    height = 160;
  const data = new Uint8Array(width * height).fill(255);
  for (let x = 0; x < width; x += 2) for (let y = 20; y < 140; y++) data[y * width + x] = 0;
  const band = { data, width, height };
  expect(glyphsOf(band).length).toBeGreaterThan(maxGlyphsPerBand);
  const started = performance.now();
  expect(readIdBand(band)).toBeNull();
  expect(readDateBand(band)).toBeNull();
  expect(performance.now() - started).toBeLessThan(1000);
});
