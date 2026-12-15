import { HttpException } from '@nestjs/common';
import { tmpdir } from 'node:os';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { createWorker, OEM, PSM } from 'tesseract.js';
import { suggest } from './domain/fields.pure';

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
    return await pipeline
      .rotate()
      .resize(2400, 2400, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#fff' })
      .grayscale()
      .png()
      .toBuffer();
  } catch (error) {
    if (error instanceof HttpException) throw error;
    if (error instanceof Error && error.message.includes('pixel limit')) {
      throw new HttpException('IMAGE_TOO_LARGE', 413);
    }
    throw new HttpException('UNREADABLE_IMAGE', 422);
  }
}

async function localWorker() {
  // Tesseract requires both language files under one directory. Pass an explicit local path.
  const langPath = await mkdtemp(join(tmpdir(), 'cottonil-ocr-'));
  try {
    for (const code of ['eng', 'ara']) {
      const directory = dirname(require.resolve('@tesseract.js-data/' + code));
      const model = code + '.traineddata.gz';
      await copyFile(join(directory, '4.0.0_best_int', model), join(langPath, model));
    }
    return await createWorker('eng+ara', OEM.LSTM_ONLY, {
      langPath,
      cacheMethod: 'none',
      errorHandler: () => {},
    });
  } finally {
    await rm(langPath, { recursive: true, force: true });
  }
}

export async function recognizeImage(image: Buffer, mime: string) {
  const input = await normalizeImage(image, mime);
  const worker = await localWorker();
  let timer: NodeJS.Timeout | undefined;
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new HttpException('UNREADABLE_IMAGE', 422)), 30_000);
    });
    const result = await Promise.race([worker.recognize(input), timeout]);
    const fields = suggest(result.data.text);
    if (!fields.some((field) => field.value)) throw new HttpException('UNREADABLE_IMAGE', 422);
    return fields;
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}
