import { HttpException } from '@nestjs/common';
import { tmpdir } from 'node:os';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { Worker } from 'node:worker_threads';
import { cairoDay, type ScanResult, type Suggestion } from '@cottonil/shared';
import {
  certificateFields,
  certificateLayout,
  lastName,
  type PageLine,
} from './domain/certificate.pure';
import { readExpiryDate, readNationalIdNumber } from './domain/id-digits.pure';
import { frontCardFields, suggest, unlabeledArabicCardName } from './domain/fields.pure';
import { readDateBand, readIdBand, type GrayBand } from './domain/glyphs.pure';

export const maxBytes = 8 * 1024 * 1024;
const maxPixels = 20_000_000;

async function normalizeImage(image: Buffer, mime: string) {
  if (image.length > maxBytes) throw new HttpException('IMAGE_TOO_LARGE', 413);
  const png = image.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  const jpeg = image.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
  if (!(png && mime === 'image/png') && !(jpeg && mime === 'image/jpeg')) {
    throw new HttpException('UNSUPPORTED_IMAGE', 415);
  }
  const pipeline = sharp(image, { limitInputPixels: maxPixels });
  try {
    const meta = await pipeline.metadata();
    if ((meta.pages ?? 1) !== 1 || !['png', 'jpeg'].includes(meta.format)) {
      throw new HttpException('UNSUPPORTED_IMAGE', 415);
    }
    const oriented = await pipeline
      .rotate()
      .resize(2400, 2400, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#fff' })
      .grayscale()
      .png()
      .toBuffer();
    const outMeta = await sharp(oriented).metadata();
    return { buffer: oriented, width: outMeta.width ?? 0, height: outMeta.height ?? 0 };
  } catch (error) {
    if (error instanceof HttpException) throw error;
    if (error instanceof Error && error.message.includes('pixel limit')) {
      throw new HttpException('IMAGE_TOO_LARGE', 413);
    }
    throw new HttpException('UNREADABLE_IMAGE', 422);
  }
}

// Tesseract exposes no handle until initialization finishes. Own the outer
// worker so a stalled startup can be stopped as well as a stalled recognition.
export async function readWorker(worker: Worker): Promise<string> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      const fail = () => reject(new HttpException('UNREADABLE_IMAGE', 422));
      timer = setTimeout(fail, 30_000);
      worker.once('error', fail);
      worker.once('exit', fail);
      worker.once('message', (text: unknown) =>
        typeof text === 'string' ? resolve(text) : fail(),
      );
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}

// Landscape photos of a whole card, roughly straight.
function isCardShaped(width: number, height: number): boolean {
  const ratio = width / height;
  return width >= 400 && height >= 250 && ratio >= 1.3 && ratio <= 1.95;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

// Where the printed numbers sit, as fractions of the card photo, with a margin for
// framing: the reader searches for the digit row inside the band.
const FRONT_ID_BAND: Box = { left: 0.4, right: 0.97, top: 0.72, bottom: 0.88 };
const FRONT_DATE_BAND: Box = { left: 0.05, right: 0.42, top: 0.72, bottom: 0.86 };
const BACK_ID_BAND: Box = { left: 0.42, right: 0.86, top: 0.05, bottom: 0.21 };

async function grayBand(input: Buffer, width: number, height: number, box: Box) {
  const { data, info } = await sharp(input)
    .extract({
      left: Math.round(width * box.left),
      top: Math.round(height * box.top),
      width: Math.round(width * (box.right - box.left)),
      height: Math.round(height * (box.bottom - box.top)),
    })
    .resize({ height: 160 })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const band: GrayBand = {
    data: new Uint8Array(data.buffer, data.byteOffset, data.length),
    width: info.width,
    height: info.height,
  };
  return band;
}

async function readCardNameCrop(
  langPath: string,
  input: Buffer,
  width: number,
  height: number,
): Promise<string | null> {
  if (!isCardShaped(width, height)) return null;
  const crop = await sharp(input)
    .extract({
      left: Math.round(width * 0.38),
      top: Math.round(height * 0.25),
      width: Math.round(width * 0.58),
      height: Math.round(height * 0.24),
    })
    .threshold(95)
    .png()
    .toBuffer();
  const worker = new Worker(join(__dirname, 'ocr.worker.js'), {
    workerData: { langPath, input: crop },
  });
  const text = await readWorker(worker);
  const lines = text
    .normalize('NFKC')
    .replace(/[\u0640\u064b-\u065f\u200e\u200f\u202a-\u202e]/g, '')
    .split(/\r?\n/)
    .map((s) => s.trim().replace(/\s+/g, ' '));
  return unlabeledArabicCardName(lines);
}

/** Certificates are enlarged to this width: a phone photo's print is often too small to read. */
const CERTIFICATE_WIDTH = 1800;
/** The width its text is read at; its digits are read at full size. */
const READ_WIDTH = 1400;

/**
 * The page with its lighting and coloured background evened out: each pixel against the average
 * around it, so black print stays black and paper turns light, in a dim or shaded photo too.
 */
async function evenlyLit(input: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(input)
    .resize({ width: CERTIFICATE_WIDTH })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const raw = { width, height, channels: 1 as const };
  const small = await sharp(data, { raw })
    .resize({ width: Math.round(width / 8) })
    .blur(5)
    .png()
    .toBuffer();
  const around = await sharp(small)
    .resize(width, height, { fit: 'fill' })
    .grayscale()
    .raw()
    .toBuffer();
  const even = Buffer.alloc(data.length);
  for (let i = 0; i < even.length; i++)
    even[i] = Math.min(255, (data[i] * 220) / Math.max(1, around[i]));
  return sharp(even, { raw }).png().toBuffer();
}

/**
 * The page's tilt in degrees, within ±6: at the right angle the print falls into rows, so the
 * count of dark pixels per row varies most.
 */
async function tiltOf(page: Buffer): Promise<number> {
  const { data, info } = await sharp(page)
    .resize({ width: 600 })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ink: [number, number][] = [];
  for (let i = 0; i < data.length; i++)
    if (data[i] < 130) ink.push([(i % info.width) - info.width / 2, Math.floor(i / info.width)]);
  let best = { degrees: 0, score: 0 };
  for (let degrees = -6; degrees <= 6; degrees += 0.5) {
    const slope = Math.tan((degrees * Math.PI) / 180);
    const rows = new Float64Array(info.height + 80);
    for (const [x, y] of ink) rows[Math.round(y - x * slope) + 40]++;
    const score = rows.reduce((sum, count) => sum + count * count, 0);
    // Level unless another angle is clearly better: turning a straight page only blurs it.
    if (score > best.score * (degrees ? 1 : 0.95)) best = { degrees, score };
  }
  return best.degrees;
}

/**
 * The computer-printed certificate («صورة قيد الميلاد»): its text with the coloured background
 * removed, and the child's number from the strip above the child's details. Null when the page is
 * not one, so the labeled reading below gets its turn.
 */
async function readCertificate(langPath: string, input: Buffer): Promise<Suggestion[] | null> {
  const lit = await evenlyLit(input);
  const degrees = await tiltOf(lit);
  const page = degrees
    ? await sharp(await sharp(lit).rotate(-degrees, { background: '#fff' }).png().toBuffer())
        .resize({ width: CERTIFICATE_WIDTH })
        .png()
        .toBuffer()
    : lit;
  const print = await sharp(page).threshold(130).withMetadata({ density: 150 }).png().toBuffer();
  const read = async (image: Buffer, line = false) =>
    JSON.parse(
      await readWorker(
        new Worker(join(__dirname, 'ocr.worker.js'), {
          workerData: { langPath, input: image, lines: true, line },
        }),
      ),
    ) as PageLine[];
  // Softer and smaller for the text reader, which skips whole rows of hard-edged thin print.
  const soft = await sharp(await sharp(print).blur(1).png().toBuffer())
    .resize({ width: READ_WIDTH })
    .withMetadata({ density: 150 })
    .png()
    .toBuffer();
  const up = CERTIFICATE_WIDTH / READ_WIDTH;
  const rows = (await read(soft)).map(({ text, top, bottom }) => ({
    text,
    top: top * up,
    bottom: bottom * up,
  }));
  const layout = certificateLayout(rows);
  if (!layout) return null;
  // The text reader sometimes skips a short centred line: a missing name is read again on its own,
  // without the frame at the sides.
  const left = Math.round(CERTIFICATE_WIDTH * 0.2);
  for (const name of ['firstName', 'fatherName', 'motherName'] as const) {
    const top = Math.max(0, Math.floor(layout.gaps[name].top));
    const height = Math.ceil(layout.gaps[name].bottom) - top;
    if (layout[name] || height < 30) continue;
    const crop = await sharp(print)
      .extract({ left, top, width: CERTIFICATE_WIDTH - 2 * left, height })
      .extend({ top: 20, bottom: 20, background: '#fff' })
      .png()
      .toBuffer();
    // Softer and smaller than the page: hard-edged thin strokes at this size read as nothing.
    const strip = await sharp(crop)
      .blur(1)
      .resize({ width: 750 })
      .withMetadata({ density: 150 })
      .png()
      .toBuffer();
    layout[name] = lastName(await read(strip, true), name === 'firstName' ? 1 : 2);
  }
  // Only above the child's details: the parents' numbers are printed below them.
  const height = Math.floor(layout.childTop);
  let nationalId: string | null = null;
  // A certificate that does not fill the photo has small digits: enlarged for a second look.
  for (const scale of height >= 40 ? [1, 1.6] : []) {
    const strip = await sharp(page)
      .extract({ left: 0, top: 0, width: CERTIFICATE_WIDTH, height })
      .png()
      .toBuffer();
    const { data, info } = await sharp(strip)
      .resize({ width: Math.round(CERTIFICATE_WIDTH * scale) })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const number = readNationalIdNumber({ data, width: info.width, height: info.height });
    // Trusted when two exposures agree, or one matched the digit shapes closely.
    if (!number || (number.votes < 2 && number.meanDistance > 0.25)) continue;
    nationalId = number.id;
    break;
  }
  return certificateFields(layout, nationalId);
}

/**
 * The expiry date on a straight card's back, or null: its line is found from the number's, in units
 * of the number's width (offsets measured on real cards by the Protection ERP).
 */
async function readCardExpiry(input: Buffer, width: number, height: number) {
  const pixels = async (left: number, top: number, w: number, h: number, scale = 1) => {
    const { data, info } = await sharp(input)
      .extract({ left, top, width: w, height: h })
      .resize(Math.round(w * scale))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  };
  // The number is only a landmark here, so a larger copy may find it on a small or pale photo.
  let row: { x0: number; x1: number; cy: number } | null = null;
  for (const scale of [1, 1.6, 2]) {
    const found = readNationalIdNumber(
      await pixels(0, 0, width, Math.round(height * 0.3), scale),
    )?.row;
    if (found) row = { x0: found.x0 / scale, x1: found.x1 / scale, cy: found.cy / scale };
    if (row) break;
  }
  if (!row) return null;
  const unit = row.x1 - row.x0;
  const left = Math.max(0, Math.round(row.x1 - 1.6 * unit));
  const right = Math.min(width, Math.round(row.x1 + 0.03 * unit));
  const top = Math.max(0, Math.round(row.cy + 0.75 * unit));
  const bottom = Math.min(height, Math.round(row.cy + 0.89 * unit));
  if (right - left < 10 || bottom - top < 5) return null;
  // Read at three sizes. A date has no check digit, so sizes that disagree leave it for HR.
  const dates = new Set<string>();
  for (const scale of [1, 1.5, 2]) {
    const read = readExpiryDate(await pixels(left, top, right - left, bottom - top, scale));
    if (read) dates.add(read);
  }
  const [date] = dates.size === 1 ? dates : [];
  // A card is valid for seven years: a date far outside that is a misread one.
  const year = cairoDay().getUTCFullYear();
  return date && Math.abs(Number(date.slice(0, 4)) - year) <= 10 ? date : null;
}

function fieldsOf(nationalId: string | null): Suggestion[] {
  return [
    { field: 'fullName', value: null, needsReview: true },
    { field: 'nationalId', value: nationalId, needsReview: true },
    { field: 'birthDate', value: null, needsReview: true },
  ];
}

export async function recognizeImage(
  image: Buffer,
  mime: string,
  kind: ScanResult['kind'] = 'nationalId',
) {
  const { buffer: input, width, height } = await normalizeImage(image, mime);
  const cardShaped = isCardShaped(width, height);
  if (kind === 'nationalIdBack') {
    // The back carries no name and no birth date: only the ID band is read.
    const nationalId = cardShaped
      ? readIdBand(await grayBand(input, width, height, BACK_ID_BAND))
      : null;
    if (!nationalId) throw new HttpException('UNREADABLE_IMAGE', 422);
    const expiry = await readCardExpiry(input, width, height);
    return expiry
      ? [
          ...fieldsOf(nationalId),
          { field: 'idExpiryDate' as const, value: expiry, needsReview: true },
        ]
      : fieldsOf(nationalId);
  }
  const langPath = await mkdtemp(join(tmpdir(), 'cottonil-ocr-'));
  try {
    for (const code of ['eng', 'ara']) {
      const directory = dirname(require.resolve('@tesseract.js-data/' + code));
      const model = code + '.traineddata.gz';
      await copyFile(join(directory, '4.0.0_best_int', model), join(langPath, model));
    }
    if (kind === 'birthCertificate') {
      const certificate = await readCertificate(langPath, input);
      if (certificate?.some((field) => field.value)) return certificate;
    }
    const worker = new Worker(join(__dirname, 'ocr.worker.js'), {
      workerData: { langPath, input },
    });
    let fields = suggest(await readWorker(worker), kind);
    if (kind === 'nationalId') {
      const nameField = fields.find((f) => f.field === 'fullName');
      if (nameField && !nameField.value) {
        const cardName = await readCardNameCrop(langPath, input, width, height);
        if (cardName) nameField.value = cardName;
      }
      fields = frontCardFields(
        fields,
        cardShaped
          ? {
              nationalId: readIdBand(await grayBand(input, width, height, FRONT_ID_BAND)),
              printedBirthDate: readDateBand(await grayBand(input, width, height, FRONT_DATE_BAND)),
            }
          : { nationalId: null, printedBirthDate: null },
      );
    }
    if (!fields.some((field) => field.value)) throw new HttpException('UNREADABLE_IMAGE', 422);
    return fields;
  } finally {
    await rm(langPath, { recursive: true, force: true });
  }
}
