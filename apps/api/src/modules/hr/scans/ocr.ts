import { HttpException } from '@nestjs/common';
import { tmpdir } from 'node:os';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { Worker } from 'node:worker_threads';
import type { ScanResult } from '@cottonil/shared';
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

async function readSidecar(sidecarUrl: string, input: Buffer): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const form = new FormData();
    form.append('image', new Blob([new Uint8Array(input)], { type: 'image/png' }), 'scan.png');
    const res = await fetch(sidecarUrl.replace(/\/$/, '') + '/ocr', {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });
    if (res.status === 413) throw new HttpException('IMAGE_TOO_LARGE', 413);
    if (!res.ok) throw new HttpException('UNREADABLE_IMAGE', 422);
    const data = (await res.json()) as { text?: unknown };
    if (typeof data.text !== 'string') throw new HttpException('UNREADABLE_IMAGE', 422);
    return data.text;
  } catch (error) {
    if (error instanceof HttpException) throw error;
    throw new HttpException('UNREADABLE_IMAGE', 422);
  } finally {
    clearTimeout(timer);
  }
}

export async function recognizeImage(
  image: Buffer,
  mime: string,
  kind: ScanResult['kind'] = 'nationalId',
) {
  const input = await normalizeImage(image, mime);
  const sidecarUrl = process.env.OCR_SIDECAR_URL?.trim();
  if (sidecarUrl) {
    const fields = suggest(await readSidecar(sidecarUrl, input), kind);
    if (!fields.some((field) => field.value)) throw new HttpException('UNREADABLE_IMAGE', 422);
    return fields;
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
    const fields = suggest(await readWorker(worker), kind);
    if (!fields.some((field) => field.value)) throw new HttpException('UNREADABLE_IMAGE', 422);
    return fields;
  } finally {
    await rm(langPath, { recursive: true, force: true });
  }
}
