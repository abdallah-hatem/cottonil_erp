import { HttpException } from '@nestjs/common';
import { tmpdir } from 'node:os';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { Worker } from 'node:worker_threads';
import type { ScanResult, Suggestion } from '@cottonil/shared';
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
    return fieldsOf(nationalId);
  }
  const langPath = await mkdtemp(join(tmpdir(), 'cottonil-ocr-'));
  try {
    for (const code of ['eng', 'ara']) {
      const directory = dirname(require.resolve('@tesseract.js-data/' + code));
      const model = code + '.traineddata.gz';
      await copyFile(join(directory, '4.0.0_best_int', model), join(langPath, model));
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
