import type { Page, Route } from '@playwright/test';
import { randomUUID } from 'node:crypto';

export type Kind = 'nationalId' | 'nationalIdBack' | 'birthCertificate';
export type Read = {
  fullName?: string | null;
  nationalId?: string | null;
  birthDate?: string | null;
  address?: string | null;
  religion?: string | null;
  idExpiryDate?: string | null;
  motherName?: string | null;
};

/** What each document reads, as the API answers it (the birth date comes from the national ID). */
const readsOf = {
  nationalId: ['fullName', 'nationalId', 'address'],
  nationalIdBack: ['nationalId', 'religion', 'idExpiryDate'],
  birthCertificate: ['fullName', 'nationalId', 'motherName'],
} as const;

/** A PNG holding `lines` of synthetic text, drawn in the page. */
export async function syntheticDocumentPng(page: Page, lines: string[]): Promise<Buffer> {
  const dataUrl = await page.evaluate((textLines) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1300;
    canvas.height = 95 * textLines.length + 60;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000000';
    ctx.font = '60px Arial, sans-serif';
    textLines.forEach((line, i) => ctx.fillText(line, 60, 90 + i * 95));
    return canvas.toDataURL('image/png');
  }, lines);
  return Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64');
}

/** The `kind` form field of a routed scan upload. */
export function uploadedKind(route: Route): Kind {
  const body = route.request().postData() ?? '';
  return (/name="kind"\r\n\r\n(\w+)/.exec(body)?.[1] ?? 'nationalId') as Kind;
}

/** The API's answer to a scan of `kind` that read `read`. */
export function scanRead(kind: Kind, read: Read) {
  return {
    status: 201,
    contentType: 'application/json',
    body: JSON.stringify({
      success: true,
      statusCode: 201,
      message: 'OK',
      timestamp: new Date().toISOString(),
      data: {
        scanId: randomUUID(),
        kind,
        expiresAt: new Date(Date.now() + 900000).toISOString(),
        fields: readsOf[kind].map((field) => ({
          field,
          value: read[field] ?? null,
          needsReview: true,
        })),
      },
    }),
  };
}

/** The API refusing a request with `error`. */
export function refusal(status: number, error: string) {
  return {
    status,
    contentType: 'application/json',
    body: JSON.stringify({
      success: false,
      statusCode: status,
      error,
      message: error,
      timestamp: new Date().toISOString(),
    }),
  };
}

/** Replacing an image discards its earlier scan; answer those deletes without the API. */
export async function routeScanDeletes(page: Page) {
  await page.route('**/api/v1/hr/scans/*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, statusCode: 200, data: { removed: true } }),
    }),
  );
}

/** Uploads a sample image into the document tab that is open. */
export async function upload(page: Page, name: string) {
  await page.locator('input[type=file]').setInputFiles({
    name,
    mimeType: 'image/png',
    buffer: await syntheticDocumentPng(page, ['Sample']),
  });
}
