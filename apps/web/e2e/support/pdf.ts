import type { Page } from '@playwright/test';

/** A4 in PDF units (1/72 inch). */
export const a4 = { width: 595, height: 842 };
/** An ID card at its printed size. */
export const cardSize = { width: 243, height: 153 };

export interface Picture {
  jpeg: Buffer;
  /** Pixels in the JPEG. */
  pixels: { width: number; height: number };
  /** Where it goes on the page, from the top left, in PDF units. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A PDF as a scanner writes it: JPEG pictures placed on blank pages. */
export function pdfOf(pages: Picture[][], size = a4): Buffer {
  const objects: Buffer[] = [];
  const add = (head: string, stream?: Buffer) =>
    objects.push(
      stream
        ? Buffer.concat([
            Buffer.from(`<< ${head} /Length ${stream.length} >>\nstream\n`),
            stream,
            Buffer.from('\nendstream'),
          ])
        : Buffer.from(`<< ${head} >>`),
    );
  add('/Type /Catalog /Pages 2 0 R');
  const kids: number[] = [];
  objects.push(Buffer.alloc(0));
  for (const pictures of pages) {
    const names = pictures.map((p, i) => {
      const { width, height } = p.pixels;
      add(
        `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
        p.jpeg,
      );
      return `/P${i} ${objects.length} 0 R`;
    });
    const drawn = pictures.map(
      (p, i) =>
        `q ${p.width} 0 0 ${p.height} ${p.x} ${size.height - p.y - p.height} cm /P${i} Do Q`,
    );
    add('', Buffer.from(drawn.join('\n')));
    add(
      `/Type /Page /Parent 2 0 R /MediaBox [0 0 ${size.width} ${size.height}] /Contents ${objects.length} 0 R /Resources << /XObject << ${names.join(' ')} >> >>`,
    );
    kids.push(objects.length);
  }
  objects[1] = Buffer.from(
    `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((n) => `${n} 0 R`).join(' ')}] >>`,
  );

  const parts = [Buffer.from('%PDF-1.4\n')];
  const offsets: number[] = [];
  let at = parts[0].length;
  objects.forEach((object, i) => {
    offsets.push(at);
    const part = Buffer.concat([
      Buffer.from(`${i + 1} 0 obj\n`),
      object,
      Buffer.from('\nendobj\n'),
    ]);
    parts.push(part);
    at += part.length;
  });
  const rows = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  parts.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${rows}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(parts);
}

/** A synthetic card: `lines` on a tinted ground, with the shape of an ID card. */
export async function cardPicture(page: Page, lines: string[], ground = '#d5e3dc') {
  const pixels = { width: 1600, height: 1008 };
  const url = await page.evaluate(
    ({ lines, ground, width, height }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = ground;
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#000';
      ctx.font = '72px Arial, sans-serif';
      lines.forEach((line, i) => ctx.fillText(line, 80, 260 + i * 160));
      return canvas.toDataURL('image/jpeg', 0.92);
    },
    { lines, ground, ...pixels },
  );
  return { jpeg: Buffer.from(url.split(',')[1], 'base64'), pixels };
}
