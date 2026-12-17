import { isoDate, isValidEgyptianId } from './egyptian-id.pure';

// Reads the printed digits of an Egyptian ID card from a grayscale band of the
// photo by shape, without OCR models. Arabic-Indic digits are written left to
// right inside a number, so glyphs are read in x order.

export interface GrayBand {
  data: Uint8Array;
  width: number;
  height: number;
}

export type GlyphSymbol = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '/';
type Candidate = GlyphSymbol | 'noise';

export interface Glyph {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  area: number;
  // Ink mask of the glyph's bounding box, row by row.
  mask: Uint8Array;
}

export interface GlyphFeatures {
  relHeight: number;
  aspect: number;
  fill: number;
  topRuns: number;
  middleRuns: number;
  bottomRuns: number;
  holes: number;
  holeY: number;
  slant: number;
  topSpan: number;
  bottomSpan: number;
}

export function otsuThreshold(data: Uint8Array): number {
  const histogram = new Array<number>(256).fill(0);
  for (const value of data) histogram[value]++;
  const total = data.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * histogram[i];
  let below = 0;
  let belowSum = 0;
  let best = 0;
  let threshold = 0;
  for (let t = 0; t < 256; t++) {
    below += histogram[t];
    if (below === 0) continue;
    const above = total - below;
    if (above === 0) break;
    belowSum += t * histogram[t];
    const meanBelow = belowSum / below;
    const meanAbove = (sum - belowSum) / above;
    const between = below * above * (meanBelow - meanAbove) ** 2;
    if (between > best) {
      best = between;
      threshold = t + 1;
    }
  }
  return threshold;
}

export function inkMask(band: GrayBand): Uint8Array {
  const ink = new Uint8Array(band.width * band.height);
  if (!band.data.length) return ink;
  let min = 255;
  let max = 0;
  for (const value of band.data) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  // A flat band has no print on it.
  if (max - min < 40) return ink;
  const cut = otsuThreshold(band.data) * 0.8;
  for (let i = 0; i < ink.length; i++) ink[i] = band.data[i] < cut ? 1 : 0;
  return closeVertically(ink, band.width, band.height, Math.max(1, Math.round(band.height / 80)));
}

// Card security print (hologram lines) cuts thin horizontal gaps through digits.
// A vertical closing bridges them without joining glyphs that sit side by side.
function closeVertically(ink: Uint8Array, width: number, height: number, r: number) {
  const pass = (source: Uint8Array, value: 0 | 1) => {
    const out = new Uint8Array(source.length);
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) {
        let hit = false;
        for (let dy = -r; dy <= r && !hit; dy++) {
          const ny = y + dy;
          if (ny >= 0 && ny < height && source[ny * width + x] === value) hit = true;
        }
        out[y * width + x] = (value === 1) === hit ? 1 : 0;
      }
    }
    return out;
  };
  return pass(pass(ink, 1), 0);
}

// 8-connected ink components, tiny specks dropped.
export function glyphsOf(band: GrayBand): Glyph[] {
  const { width, height } = band;
  const ink = inkMask(band);
  const seen = new Uint8Array(ink.length);
  const minArea = Math.max(6, (height / 40) ** 2);
  const glyphs: Glyph[] = [];
  const stack: number[] = [];
  for (let start = 0; start < ink.length; start++) {
    if (!ink[start] || seen[start]) continue;
    const pixels: number[] = [];
    seen[start] = 1;
    stack.push(start);
    let x0 = width;
    let y0 = height;
    let x1 = 0;
    let y1 = 0;
    while (stack.length) {
      const p = stack.pop() as number;
      pixels.push(p);
      const x = p % width;
      const y = (p - x) / width;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const q = ny * width + nx;
          if (ink[q] && !seen[q]) {
            seen[q] = 1;
            stack.push(q);
          }
        }
      }
    }
    if (pixels.length < minArea) continue;
    const w = x1 - x0 + 1;
    const mask = new Uint8Array(w * (y1 - y0 + 1));
    for (const p of pixels) {
      const x = p % width;
      mask[((p - x) / width - y0) * w + (x - x0)] = 1;
    }
    glyphs.push({ x0, y0, x1, y1, area: pixels.length, mask });
  }
  return glyphs.sort((a, b) => a.x0 - b.x0);
}

function runsAt(glyph: Glyph, row: number): number {
  const w = glyph.x1 - glyph.x0 + 1;
  const h = glyph.y1 - glyph.y0 + 1;
  // Bridge single-pixel gaps left by print and compression noise.
  const gap = Math.max(1, Math.round(h * 0.02));
  let runs = 0;
  let lastInk = -Infinity;
  for (let x = 0; x < w; x++) {
    if (!glyph.mask[row * w + x]) continue;
    if (x - lastInk > gap + 1) runs++;
    lastInk = x;
  }
  return runs;
}

function maxRuns(glyph: Glyph, from: number, to: number): number {
  const h = glyph.y1 - glyph.y0 + 1;
  let best = 0;
  for (let row = Math.floor(from * h); row <= Math.min(h - 1, Math.floor(to * h)); row++) {
    best = Math.max(best, runsAt(glyph, row));
  }
  return best;
}

function typicalRuns(glyph: Glyph, from: number, to: number): number {
  const h = glyph.y1 - glyph.y0 + 1;
  const counts: number[] = [];
  for (let row = Math.floor(from * h); row <= Math.min(h - 1, Math.floor(to * h)); row++) {
    counts.push(runsAt(glyph, row));
  }
  counts.sort((a, b) => a - b);
  return counts.length ? counts[Math.floor(counts.length / 2)] : 0;
}

// Background regions enclosed by ink (4-connected background).
function holesOf(glyph: Glyph): { count: number; centerY: number } {
  const w = glyph.x1 - glyph.x0 + 1;
  const h = glyph.y1 - glyph.y0 + 1;
  const label = new Int32Array(w * h).fill(-1);
  const minHole = Math.max(3, Math.round(glyph.area * 0.03));
  let count = 0;
  let centerY = 0;
  for (let start = 0; start < w * h; start++) {
    if (glyph.mask[start] || label[start] !== -1) continue;
    const stack = [start];
    label[start] = start;
    let size = 0;
    let ySum = 0;
    let touchesEdge = false;
    while (stack.length) {
      const p = stack.pop() as number;
      const x = p % w;
      const y = (p - x) / w;
      size++;
      ySum += y;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touchesEdge = true;
      for (const [nx, ny] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (!glyph.mask[q] && label[q] === -1) {
          label[q] = start;
          stack.push(q);
        }
      }
    }
    if (!touchesEdge && size >= minHole) {
      count++;
      centerY = ySum / size / h;
    }
  }
  return { count, centerY };
}

// Mean ink extent (leftmost to rightmost) of the rows, relative to the glyph width.
function span(glyph: Glyph, from: number, to: number): number {
  const w = glyph.x1 - glyph.x0 + 1;
  const h = glyph.y1 - glyph.y0 + 1;
  let total = 0;
  let rows = 0;
  for (let row = Math.floor(from * h); row <= Math.min(h - 1, Math.floor(to * h)); row++) {
    let left = -1;
    let right = -1;
    for (let x = 0; x < w; x++) {
      if (!glyph.mask[row * w + x]) continue;
      if (left < 0) left = x;
      right = x;
    }
    if (left < 0) continue;
    total += (right - left + 1) / w;
    rows++;
  }
  return rows ? total / rows : 0;
}

function inkCenterX(glyph: Glyph, from: number, to: number): number {
  const w = glyph.x1 - glyph.x0 + 1;
  const h = glyph.y1 - glyph.y0 + 1;
  let sum = 0;
  let n = 0;
  for (let row = Math.floor(from * h); row <= Math.min(h - 1, Math.floor(to * h)); row++) {
    for (let x = 0; x < w; x++) {
      if (glyph.mask[row * w + x]) {
        sum += x;
        n++;
      }
    }
  }
  return n ? sum / n : w / 2;
}

export function featuresOf(glyph: Glyph, digitHeight: number): GlyphFeatures {
  const w = glyph.x1 - glyph.x0 + 1;
  const h = glyph.y1 - glyph.y0 + 1;
  const holes = holesOf(glyph);
  return {
    relHeight: h / digitHeight,
    aspect: w / h,
    fill: glyph.area / (w * h),
    topRuns: maxRuns(glyph, 0.04, 0.3),
    middleRuns: typicalRuns(glyph, 0.45, 0.6),
    bottomRuns: typicalRuns(glyph, 0.75, 0.95),
    holes: holes.count,
    holeY: holes.centerY,
    // Positive when the top leans right of the bottom, as in "/".
    slant: (inkCenterX(glyph, 0, 0.2) - inkCenterX(glyph, 0.8, 1)) / h,
    topSpan: span(glyph, 0.05, 0.25),
    bottomSpan: span(glyph, 0.75, 0.95),
  };
}

function isSlash(f: Pick<GlyphFeatures, 'aspect' | 'slant'>): boolean {
  // "/" is tall and thin like ١, but its top leans right where ١ leans left.
  return f.aspect < 0.45 && f.slant > 0.1;
}

export function classify(f: GlyphFeatures): Candidate[] {
  if (f.relHeight > 1.6 || f.relHeight < 0.2) return ['noise'];
  if (f.relHeight < 0.6) {
    // ٥ is a loop shorter than the tall digits.
    if (f.holes >= 1 && f.relHeight >= 0.4) return ['5'];
    // ٠ is a compact dot; anything else this small is a speck or a seal mark.
    return f.relHeight >= 0.22 && f.aspect >= 0.45 && f.aspect <= 2 && f.fill >= 0.45
      ? ['0']
      : ['noise'];
  }
  if (f.aspect > 1.3) return ['noise'];
  if (isSlash(f)) return ['/'];
  if (f.aspect < 0.45 && f.slant > 0.05) return ['1', '/'];
  if (f.holes >= 1) return f.holeY < 0.42 ? ['9'] : ['5'];
  // ٨ opens downwards; its apex may split into two runs in a thin print.
  if (f.bottomSpan > f.topSpan * 1.3 && (f.middleRuns >= 2 || f.bottomRuns >= 2)) return ['8'];
  // ٣ has three prongs on top, ٢ two; noisy crops lose some, so several rows count.
  if (f.topRuns >= 3) return ['3'];
  // ٧ opens upwards: two arms still apart at mid height.
  if (f.topRuns === 2) return f.middleRuns >= 2 && f.topSpan > f.bottomSpan ? ['7'] : ['2'];
  if (f.aspect < 0.42) return ['1'];
  // ٤ is narrow on top and wide at the foot; ٦ hangs a wide top bar over a stem.
  if (f.bottomSpan > f.topSpan * 1.5) return ['4'];
  if (f.topSpan > f.bottomSpan * 1.5) return ['6'];
  return ['4', '6'];
}

interface Row {
  glyphs: Glyph[];
  digitHeight: number;
}

const heightOf = (g: Glyph) => g.y1 - g.y0 + 1;

export const maxGlyphsPerBand = 200;

// Digit rows: the glyphs whose vertical centre falls inside a tall seed glyph.
// The digit height is the tallest member that is not a "/" (which stands taller).
function rowsOf(glyphs: Glyph[], bandHeight: number): Row[] {
  // A 14-digit band with seal noise has a few dozen glyphs; far more is texture, not a number.
  if (glyphs.length > maxGlyphsPerBand) return [];
  const slash = new Map(glyphs.map((g) => [g, isSlash(featuresOf(g, heightOf(g)))]));
  const seeds = glyphs
    .filter((g) => {
      const h = heightOf(g);
      return h >= bandHeight * 0.08 && h <= bandHeight * 0.9 && (g.x1 - g.x0 + 1) / h <= 1.2;
    })
    .sort((a, b) => heightOf(b) - heightOf(a));
  const rows: Row[] = [];
  const seen = new Set<string>();
  for (const seed of seeds) {
    const members = glyphs.filter((g) => {
      const center = (g.y0 + g.y1) / 2;
      return center >= seed.y0 && center <= seed.y1 && heightOf(g) <= heightOf(seed);
    });
    const digits = members.filter((g) => heightOf(g) >= heightOf(seed) * 0.6 && !slash.get(g));
    if (digits.length < 2) continue;
    const key = members.map((g) => g.x0 + ':' + g.y0).join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({ glyphs: members, digitHeight: Math.max(...digits.map(heightOf)) });
  }
  return rows;
}

type Accept = (prefix: string) => boolean;

// Distinct readings of `length` symbols from glyphs in x order. Glyphs before the
// first symbol and after the last are ignored; glyphs in between may be skipped
// only when they may be noise. Stops once a second reading shows up, and gives up
// (as ambiguous) on bands too noisy to search.
function readings(options: Candidate[][], length: number, accept: Accept): string[] {
  const found = new Set<string>();
  let budget = 100_000;
  const walk = (i: number, prefix: string): void => {
    if (found.size > 1 || --budget < 0) return;
    if (prefix.length === length) {
      found.add(prefix);
      return;
    }
    if (i >= options.length) return;
    for (const option of options[i]) {
      if (option === 'noise') {
        if (prefix) walk(i + 1, prefix);
      } else if (accept(prefix + option)) {
        walk(i + 1, prefix + option);
      }
    }
  };
  for (let start = 0; start < options.length && found.size < 2; start++) walk(start, '');
  return budget < 0 ? ['', ''] : [...found];
}

function readBand(band: GrayBand, length: number, accept: Accept): string | null {
  if (band.width < 1 || band.height < 1 || band.data.length < band.width * band.height) {
    return null;
  }
  const all = new Set<string>();
  for (const row of rowsOf(glyphsOf(band), band.height)) {
    const options = row.glyphs.map((g) => classify(featuresOf(g, row.digitHeight)));
    const found = readings(options, length, accept);
    if (found.length > 1) return null;
    found.forEach((reading) => all.add(reading));
    if (all.size > 1) return null;
  }
  return all.size === 1 ? [...all][0] : null;
}

function acceptId(prefix: string): boolean {
  const n = prefix.length;
  if (!/^\d+$/.test(prefix)) return false;
  if (n === 1) return prefix === '2' || prefix === '3';
  if (n === 7) {
    const century = prefix[0] === '2' ? 1900 : 2000;
    return (
      isoDate(century + Number(prefix.slice(1, 3)), prefix.slice(3, 5), prefix.slice(5, 7)) !== null
    );
  }
  if (n === 14) return isValidEgyptianId(prefix);
  return true;
}

// The single 14-digit reading that is a valid national ID, or null.
export function readIdBand(band: GrayBand): string | null {
  return readBand(band, 14, acceptId);
}

function acceptDate(prefix: string): boolean {
  const n = prefix.length;
  const symbol = prefix[n - 1];
  if (n === 5 || n === 8) return symbol === '/';
  if (symbol === '/') return false;
  // Birth years on a current card are 19xx or 20xx.
  if (n === 2) return prefix === '19' || prefix === '20';
  if (n === 10)
    return isoDate(Number(prefix.slice(0, 4)), prefix.slice(5, 7), prefix.slice(8)) !== null;
  return true;
}

// A printed YYYY/MM/DD date as YYYY-MM-DD, or null when no single valid date reads.
export function readDateBand(band: GrayBand): string | null {
  const reading = readBand(band, 10, acceptDate);
  return reading ? reading.replace(/\//g, '-') : null;
}
