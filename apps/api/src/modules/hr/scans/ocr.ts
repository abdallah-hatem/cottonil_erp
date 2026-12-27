import { HttpException } from '@nestjs/common';
import { tmpdir } from 'node:os';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { Worker } from 'node:worker_threads';
import {
  cairoDay,
  decodeEgyptianIdBirthDate,
  isoDay,
  type ScanResult,
  type Suggestion,
} from '@cottonil/shared';
import {
  backCardFields,
  cardAddressOf,
  frontCardFields,
  suggest,
  textLines,
  unlabeledArabicCardName,
} from './domain/fields.pure';
import { readDateBand, readIdBand, type GrayBand } from './domain/glyphs.pure';
import { correctName } from './domain/names.pure';
import {
  inkMask,
  readExpiryDate,
  readNationalIdNumber,
  type NumberRead,
} from './domain/id-digits.pure';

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

function readText(langPath: string, input: Buffer): Promise<string> {
  return readWorker(
    new Worker(join(__dirname, 'ocr.worker.js'), { workerData: { langPath, input } }),
  );
}

/** Several crops read by one recognizer, each as one block (or one line), in order. */
async function readTexts(langPath: string, inputs: Buffer[], line = false): Promise<string[]> {
  const worker = new Worker(join(__dirname, 'ocr.worker.js'), {
    workerData: { langPath, inputs, line },
  });
  return (await readWorker(worker)).split('\f');
}

// ── A card found by its number row ───────────────────────────────────────────
// The 14-digit row is found wherever the card sits (any of four quarter turns), and fixes the
// card's scale, tilt and position: every text line is placed relative to it, in units of the
// row's width W. Offsets are the Protection ERP's, measured on real cards.

interface LocatedCard {
  image: Buffer;
  width: number;
  height: number;
  read: NumberRead;
}

async function rgba(image: Buffer) {
  const { data, info } = await sharp(image)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/**
 * A reading is trusted when two ink exposures agree or it matched the digit shapes closely: on
 * real cards the one wrong number that still passed the check digit had one vote at 0.36.
 */
const trusted = (read: NumberRead | null) =>
  read && (read.votes >= 2 || read.meanDistance <= 0.25) ? read : null;

async function locateCard(input: Buffer): Promise<LocatedCard | null> {
  for (const turn of [0, 90, 270, 180]) {
    const turned = turn ? await sharp(input).rotate(turn).png().toBuffer() : input;
    const pixels = await rgba(turned);
    const read = trusted(readNationalIdNumber(pixels));
    if (!read) continue;
    const degrees = (read.angle * 180) / Math.PI;
    if (Math.abs(degrees) < 0.3)
      return { image: turned, width: pixels.width, height: pixels.height, read };
    // Straightened so the text lines run level, then the row found again in the new frame.
    const level = await sharp(turned).rotate(-degrees, { background: '#fff' }).png().toBuffer();
    const levelPixels = await rgba(level);
    const again = readNationalIdNumber(levelPixels);
    if (again?.id === read.id)
      return { image: level, width: levelPixels.width, height: levelPixels.height, read: again };
    return { image: turned, width: pixels.width, height: pixels.height, read };
  }
  return null;
}

/** A band relative to the row: `dy` row-widths above its centre (negative below), `half` tall. */
interface Band {
  dy: number;
  left: number;
  half: number;
}
const FRONT_LINES: Band[] = [
  { dy: 0.64, left: 1.25, half: 0.05 },
  { dy: 0.525, left: 1.25, half: 0.05 },
  { dy: 0.373, left: 1.25, half: 0.05 },
  { dy: 0.27, left: 1.25, half: 0.05 },
];
const BACK_EXPIRY: Band = { dy: -0.82, left: 1.6, half: 0.07 };
// Gender, religion and marital status sit between the job lines and the expiry line.
const BACK_STATUS: Band = { dy: -0.6, left: 1.6, half: 0.3 };

async function cropBand(card: LocatedCard, band: Band, scaleTo?: number) {
  const { row } = card.read;
  const W = row.x1 - row.x0;
  const x0 = Math.max(0, Math.round(row.x1 - band.left * W));
  const x1 = Math.min(card.width, Math.round(row.x1 + 0.03 * W));
  const y0 = Math.max(0, Math.round(row.cy - (band.dy + band.half) * W));
  const y1 = Math.min(card.height, Math.round(row.cy - (band.dy - band.half) * W));
  if (x1 - x0 < 10 || y1 - y0 < 5) return null;
  const crop = sharp(card.image).extract({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 });
  return (scaleTo ? crop.resize({ height: scaleTo }) : crop).png().toBuffer();
}

/**
 * A band reduced to its black print on white: the card's pyramids, sphinx and guilloche are light
 * or coloured, and left in they swamp the text reader.
 */
async function printOnly(crop: Buffer, threshold: number): Promise<Buffer> {
  const pixels = await rgba(crop);
  const mask = inkMask(pixels, threshold);
  return sharp(Buffer.from(mask.map((ink) => (ink ? 0 : 255))), {
    raw: { width: pixels.width, height: pixels.height, channels: 1 },
  })
    .extend({ top: 12, bottom: 12, left: 12, right: 12, background: '#fff' })
    .withMetadata({ density: 70 })
    .png()
    .toBuffer();
}

const arabicLine = (text: string) =>
  textLines(text)
    .filter((line) => (line.match(/\p{Script=Arabic}/gu)?.length ?? 0) >= 2)
    .join(' ')
    .trim();

/** Name and address from a located front: two name lines, then two address lines. */
async function frontLines(langPath: string, card: LocatedCard) {
  const crops = await Promise.all(FRONT_LINES.map((band) => cropBand(card, band, 96)));
  if (crops.some((crop) => !crop)) return { fullName: null, address: null };
  const prepared = await Promise.all((crops as Buffer[]).map((crop) => printOnly(crop, 130)));
  const [first, family, street, area] = (await readTexts(langPath, prepared, true)).map(arabicLine);
  const name = unlabeledArabicCardName([first, family].filter(Boolean));
  const fullName = name && correctName(name);
  return { fullName, address: cardAddressOf([street, area]) };
}

async function backDetails(langPath: string, card: LocatedCard, today: string) {
  const expiryCrop = await cropBand(card, BACK_EXPIRY);
  const statusCrop = await cropBand(card, BACK_STATUS);
  const idExpiryDate = expiryCrop ? readExpiryDate(await rgba(expiryCrop)) : null;
  const crops = [statusCrop, expiryCrop].flatMap((crop) => (crop ? [crop] : []));
  const [statusText = '', expiryText = ''] = await readTexts(
    langPath,
    await Promise.all(crops.map((crop) => printOnly(crop, 130))),
  );
  const fromText = backCardFields(statusText + '\n' + expiryText, today);
  return {
    religion: fromText.find((f) => f.field === 'religion')?.value ?? null,
    idExpiryDate: idExpiryDate ?? fromText.find((f) => f.field === 'idExpiryDate')?.value ?? null,
  };
}

/** The text in one part of a card photo, black print only. */
async function readCardCrop(
  langPath: string,
  input: Buffer,
  width: number,
  height: number,
  box: Box,
): Promise<string[]> {
  const crop = await sharp(input)
    .extract({
      left: Math.round(width * box.left),
      top: Math.round(height * box.top),
      width: Math.round(width * (box.right - box.left)),
      height: Math.round(height * (box.bottom - box.top)),
    })
    .threshold(95)
    .png()
    .toBuffer();
  return textLines(await readText(langPath, crop));
}

/** Narrower whole pages are enlarged before reading: a phone photo of a certificate is often ~350 px. */
const PAGE_MIN_WIDTH = 1400;

// The front's text block beside the photo: two name lines, then two address lines.
const FRONT_NAME_BAND: Box = { left: 0.38, right: 0.96, top: 0.25, bottom: 0.49 };
const FRONT_ADDRESS_BAND: Box = { left: 0.38, right: 0.96, top: 0.47, bottom: 0.71 };

/** Tesseract's language data, copied where a worker can read it, for as long as `read` runs. */
async function withLanguages<T>(read: (langPath: string) => Promise<T>): Promise<T> {
  const langPath = await mkdtemp(join(tmpdir(), 'cottonil-ocr-'));
  try {
    for (const code of ['eng', 'ara']) {
      const directory = dirname(require.resolve('@tesseract.js-data/' + code));
      const model = code + '.traineddata.gz';
      await copyFile(join(directory, '4.0.0_best_int', model), join(langPath, model));
    }
    return await read(langPath);
  } finally {
    await rm(langPath, { recursive: true, force: true });
  }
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
  const today = isoDay(cairoDay());
  // The band reader reads a straight, cropped card; the shape reader finds the number anywhere
  // (photos with background, sideways, tilted). The band reader's number wins when it has one.
  const bandId =
    kind === 'birthCertificate' || !cardShaped
      ? null
      : readIdBand(
          await grayBand(
            input,
            width,
            height,
            kind === 'nationalIdBack' ? BACK_ID_BAND : FRONT_ID_BAND,
          ),
        );
  const card = kind === 'birthCertificate' ? null : await locateCard(input);
  if (kind === 'nationalIdBack') {
    // The back carries no name and no birth date: its number, religion and expiry date.
    const fields = await withLanguages(async (langPath): Promise<Suggestion[]> => {
      if (card) {
        const details = await backDetails(langPath, card, today);
        return [
          ...fieldsOf(bandId ?? card.read.id),
          { field: 'religion', value: details.religion, needsReview: true },
          { field: 'idExpiryDate', value: details.idExpiryDate, needsReview: true },
        ];
      }
      return [...fieldsOf(bandId), ...backCardFields(await readText(langPath, input), today)];
    });
    if (!fields.some((field) => field.value)) throw new HttpException('UNREADABLE_IMAGE', 422);
    return fields;
  }
  return withLanguages(async (langPath): Promise<Suggestion[]> => {
    if (kind === 'nationalId' && card && !bandId) {
      const lines = await frontLines(langPath, card);
      const address = lines.address;
      // A name the bands missed may still be labeled somewhere in the page's text.
      const fullName =
        lines.fullName ??
        suggest(await readText(langPath, input)).find((f) => f.field === 'fullName')?.value ??
        null;
      const nationalId = card.read.id;
      return [
        { field: 'fullName', value: fullName, needsReview: true },
        { field: 'nationalId', value: nationalId, needsReview: true },
        { field: 'birthDate', value: decodeEgyptianIdBirthDate(nationalId), needsReview: true },
        { field: 'address', value: address, needsReview: true },
      ];
    }
    // A small scan's print is below what the text reader can see: enlarged first.
    const page =
      width < PAGE_MIN_WIDTH
        ? await sharp(input).resize({ width: PAGE_MIN_WIDTH }).png().toBuffer()
        : input;
    let fields = suggest(await readText(langPath, page), kind);
    if (kind === 'nationalId') {
      const nameField = fields.find((f) => f.field === 'fullName');
      if (cardShaped && nameField && !nameField.value) {
        const lines = await readCardCrop(langPath, input, width, height, FRONT_NAME_BAND);
        const cardName = unlabeledArabicCardName(lines);
        if (cardName) nameField.value = cardName;
      }
      fields = frontCardFields(
        fields,
        cardShaped
          ? {
              nationalId: bandId,
              printedBirthDate: readDateBand(await grayBand(input, width, height, FRONT_DATE_BAND)),
            }
          : { nationalId: null, printedBirthDate: null },
      );
      const address = card
        ? (await frontLines(langPath, card)).address
        : cardShaped
          ? cardAddressOf(await readCardCrop(langPath, input, width, height, FRONT_ADDRESS_BAND))
          : null;
      fields.push({ field: 'address', value: address, needsReview: true });
    }
    if (!fields.some((field) => field.value)) throw new HttpException('UNREADABLE_IMAGE', 422);
    return fields;
  });
}
