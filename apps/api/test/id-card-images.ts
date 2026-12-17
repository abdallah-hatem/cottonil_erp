/**
 * Synthetic Egyptian ID card images for the OCR tests. API tests only.
 * Digits are drawn as SVG strokes with the structural features of the card's
 * Arabic-Indic print (no fonts: CI may lack Arabic-Indic glyphs). Synthetic IDs,
 * names and dates only; real cards never enter the repo.
 */
import sharp from 'sharp';

// Shapes in a box one digit tall (y 0 → 1), drawn with round strokes.
const STROKE = 0.13;
const SHAPES: Record<string, string> = {
  // ٠ is a compact dot on the lower half of the row.
  '0': '<ellipse cx="0.2" cy="0.62" rx="0.13" ry="0.2" fill="#111"/>',
  '1': '<path d="M0.16 0.04 L0.26 0.96"/>',
  // Two prongs on top (stem + hook), one stroke below.
  '2': '<path d="M0.22 0.96 L0.18 0.34 M0.1 0.04 L0.18 0.34 Q0.36 0.4 0.5 0.3 L0.52 0.04"/>',
  // Three prongs on top.
  '3': '<path d="M0.22 0.96 L0.18 0.34 M0.08 0.04 L0.18 0.34 Q0.4 0.42 0.62 0.3 L0.64 0.04 M0.37 0.37 L0.36 0.06"/>',
  // Narrow on top, wide at the foot.
  '4': '<path d="M0.34 0.02 L0.3 0.3 Q0.04 0.4 0.08 0.62 Q0.1 1 0.62 0.94"/>',
  // A loop shorter than the tall digits, its hole in the middle.
  '5': '<ellipse cx="0.28" cy="0.6" rx="0.2" ry="0.3" fill="none"/>',
  // A wide bar on top of a stem.
  '6': '<path d="M0.06 0.06 L0.5 0.06 L0.44 0.96"/>',
  // Opens upwards.
  '7': '<path d="M0.06 0.04 L0.3 0.96 L0.54 0.04"/>',
  // Opens downwards.
  '8': '<path d="M0.06 0.96 L0.3 0.04 L0.54 0.96"/>',
  // A loop on top of a stem.
  '9': '<circle cx="0.24" cy="0.24" r="0.16" fill="none"/><path d="M0.4 0.26 L0.34 0.96"/>',
  // Tall, thin and leaning right.
  '/': '<path d="M0.12 1.12 L0.4 -0.12"/>',
  // A plain bar: tall, single stroke, no feature that tells ٤ from ٦.
  '?': '<rect x="0.05" y="0" width="0.4" height="1" fill="#111"/>',
};

export interface NumberLayout {
  x: number;
  top: number;
  height: number;
  advance: number;
}

/** SVG markup of `text` (digits, "/" or "?" for an ambiguous bar), left to right. */
export function numberSvg(text: string, { x, top, height, advance }: NumberLayout): string {
  return [...text]
    .map((symbol, i) => {
      const shape = SHAPES[symbol];
      if (!shape) throw new Error('No synthetic shape for ' + symbol);
      return `<g transform="translate(${x + i * advance} ${top}) scale(${height})" stroke="#111" stroke-width="${STROKE}" stroke-linecap="round" stroke-linejoin="round" fill="none">${shape}</g>`;
    })
    .join('');
}

/** Seal-like marks around a row: specks between the digits, a faint ring, dashes and blobs off it. */
export function sealNoiseSvg({ x, top, height, advance }: NumberLayout, count: number): string {
  const marks: string[] = [];
  for (let i = 0; i < count; i++) {
    const cx = x + (i + 0.85) * advance;
    marks.push(`<circle cx="${cx}" cy="${top + height * 0.45}" r="${height * 0.05}" fill="#111"/>`);
    if (i % 3 === 0) {
      marks.push(
        `<rect x="${cx - height * 0.25}" y="${top + height * 1.45}" width="${height * 0.5}" height="${height * 0.08}" fill="#111"/>`,
      );
      marks.push(
        `<circle cx="${cx}" cy="${top - height * 0.75}" r="${height * 0.12}" fill="#111"/>`,
      );
    }
  }
  marks.push(
    `<circle cx="${x + advance * 3}" cy="${top + height / 2}" r="${height * 1.1}" fill="none" stroke="#aaa" stroke-width="${height * 0.06}"/>`,
  );
  return marks.join('');
}

async function svgToPng(width: number, height: number, body: string): Promise<Buffer> {
  return sharp(
    Buffer.from(
      `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#f4f4f4"/>${body}</svg>`,
    ),
  )
    .png()
    .toBuffer();
}

/** A grayscale band 160 px tall, as the reader receives it. */
export async function bandOf(
  text: string,
  options: { noise?: boolean; extraSvg?: string; width?: number } = {},
) {
  const layout = { x: 40, top: 52, height: 56, advance: 50 };
  const width = options.width ?? layout.x * 2 + text.length * layout.advance;
  const body =
    (options.noise ? sealNoiseSvg(layout, text.length) : '') +
    numberSvg(text, layout) +
    (options.extraSvg ?? '');
  const { data, info } = await sharp(await svgToPng(width, 160, body))
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    data: new Uint8Array(data.buffer, data.byteOffset, data.length),
    width: info.width,
    height: info.height,
  };
}

export const FRONT_ID_LAYOUT: NumberLayout = { x: 760, top: 790, height: 56, advance: 50 };
export const FRONT_DATE_LAYOUT: NumberLayout = { x: 150, top: 785, height: 44, advance: 40 };
export const BACK_ID_LAYOUT: NumberLayout = { x: 780, top: 110, height: 40, advance: 38 };

/**
 * A card photo (1600 × 1000 unless `width`/`height` say otherwise). `name` is
 * printed as a labeled Latin line so Tesseract can read it without Arabic fonts.
 */
export async function cardImage(options: {
  side?: 'front' | 'back';
  id?: string;
  date?: string;
  name?: string;
  width?: number;
  height?: number;
}): Promise<Buffer> {
  const width = options.width ?? 1600;
  const height = options.height ?? 1000;
  const scale = (layout: NumberLayout): NumberLayout => ({
    x: (layout.x / 1600) * width,
    top: (layout.top / 1000) * height,
    height: (layout.height / 1000) * height,
    advance: (layout.advance / 1000) * height,
  });
  const parts: string[] = [];
  if (options.name) {
    parts.push(
      `<text x="${width * 0.42}" y="${height * 0.33}" font-size="64" font-family="Arial,sans-serif" fill="#111">Name: ${options.name}</text>`,
    );
  }
  if (options.side === 'back') {
    const layout = scale(BACK_ID_LAYOUT);
    if (options.id)
      parts.push(sealNoiseSvg(layout, options.id.length), numberSvg(options.id, layout));
  } else {
    if (options.id) parts.push(numberSvg(options.id, scale(FRONT_ID_LAYOUT)));
    if (options.date) parts.push(numberSvg(options.date, scale(FRONT_DATE_LAYOUT)));
  }
  return svgToPng(width, height, parts.join(''));
}
