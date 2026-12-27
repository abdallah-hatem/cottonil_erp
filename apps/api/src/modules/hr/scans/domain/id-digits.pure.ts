import { cairoDay, isValidEgyptianId, yearsBefore } from '@cottonil/shared';
import TEMPLATES from './id-digit-templates.json';

/**
 * Reads the 14-digit number printed on an Egyptian birth certificate from raw RGBA pixels.
 * Ported from the Protection ERP's ID reader.
 *
 * The number is found by its *shape*: a horizontal row of ~14 separate, similar-sized blobs
 * (every Arabic-Indic digit is one stroke; ٠ is a lone dot). Each blob is matched against ٠–٩
 * drawn from several Arabic fonts (`id-digit-templates.json`), and a reading is offered only when
 * the best one is a valid national ID, check digit included.
 */

export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

interface Blob {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  area: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}
interface Labeled extends Blob {
  id: number;
}
interface Candidate {
  digit: number;
  distance: number;
}
interface Template {
  digit: number;
  v: number[];
  aspect: number;
  relH: number;
}

/** Side of the square grid a glyph is resampled to. Must match the templates. */
const GRID = 12;
const templates = (TEMPLATES as { templates: Template[] }).templates;

/**
 * Ink mask: dark *and* neutral. The card's printing is near-black; its pyramids, sphinx and
 * guilloche are light or brown, so the saturation test strips them even where they are dark, with
 * an allowance that grows with darkness for print sitting on coloured artwork.
 */
function inkMask(img: Pixels, threshold: number): Uint8Array {
  const { width, height, data } = img;
  const mask = new Uint8Array(width * height);
  for (let i = 0, p = 0; p < mask.length; i += 4, p++) {
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    mask[p] = lum < threshold && sat < 60 + 0.5 * (threshold - lum) ? 1 : 0;
  }
  return mask;
}

/** 8-connected components, with an id per pixel. Iterative: a recursive fill overflows. */
function components(mask: Uint8Array, width: number, height: number) {
  const labels = new Int32Array(mask.length);
  const blobs: Labeled[] = [];
  const stack = new Int32Array(mask.length);
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || labels[start]) continue;
    const id = blobs.length + 1;
    let top = 0;
    stack[top++] = start;
    labels[start] = id;
    let x0 = width,
      y0 = height,
      x1 = 0,
      y1 = 0,
      area = 0;
    while (top) {
      const p = stack[--top];
      const x = p % width,
        y = (p - x) / width;
      area++;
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
          if (mask[q] && !labels[q]) {
            labels[q] = id;
            stack[top++] = q;
          }
        }
      }
    }
    const w = x1 - x0 + 1,
      h = y1 - y0 + 1;
    blobs.push({ id, x0, y0, x1, y1, area, w, h, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 });
  }
  return { blobs, labels };
}

/**
 * Rejoins a glyph the mask broke into stacked pieces (٤'s thin waist drops out on a photo, leaving
 * a top loop that reads as ٠). Only pieces each clearly shorter than the pair are merged: digits in
 * the number row never stand one above another.
 */
function mergeStacked(blobs: Labeled[], labels: Int32Array, width: number): Labeled[] {
  const alive = blobs.filter((b) => b.area >= 4);
  const COL = 32;
  const columns = new Map<number, number[]>();
  alive.forEach((b, i) => {
    for (let c = Math.floor(b.x0 / COL); c <= Math.floor(b.x1 / COL); c++) {
      const column = columns.get(c);
      if (column) column.push(i);
      else columns.set(c, [i]);
    }
  });
  const parent = alive.map((_, i) => i);
  const find = (i: number) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  for (const members of columns.values()) {
    for (let m = 0; m < members.length; m++) {
      for (let n = m + 1; n < members.length; n++) {
        const i = members[m],
          j = members[n];
        const [a, b] = alive[i].y0 <= alive[j].y0 ? [alive[i], alive[j]] : [alive[j], alive[i]];
        const H = Math.max(a.h, b.h);
        if (b.y0 - a.y1 - 1 > Math.max(3, H * 0.35)) continue;
        const overlap = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + 1;
        if (overlap < 0.5 * Math.min(a.w, b.w)) continue;
        if (H > 0.75 * (Math.max(a.y1, b.y1) - Math.min(a.y0, b.y0) + 1)) continue;
        parent[find(i)] = find(j);
      }
    }
  }
  const groups = new Map<number, Labeled>();
  alive.forEach((b, i) => {
    const root = find(i);
    const g = groups.get(root);
    if (!g) {
      groups.set(root, b);
      return;
    }
    for (let y = b.y0; y <= b.y1; y++)
      for (let x = b.x0; x <= b.x1; x++)
        if (labels[y * width + x] === b.id) labels[y * width + x] = g.id;
    const x0 = Math.min(g.x0, b.x0),
      y0 = Math.min(g.y0, b.y0),
      x1 = Math.max(g.x1, b.x1),
      y1 = Math.max(g.y1, b.y1);
    Object.assign(g, {
      x0,
      y0,
      x1,
      y1,
      area: g.area + b.area,
      w: x1 - x0 + 1,
      h: y1 - y0 + 1,
      cx: (x0 + x1) / 2,
      cy: (y0 + y1) / 2,
    });
  });
  return [...groups.values()];
}

/** A glyph as a GRID×GRID ink-coverage vector, stretched to fill the grid; only its own pixels. */
function glyphVector(labels: Int32Array, width: number, blob: Labeled): number[] {
  const cells = new Float32Array(GRID * GRID);
  const counts = new Float32Array(GRID * GRID);
  for (let y = blob.y0; y <= blob.y1; y++) {
    const gy = Math.min(GRID - 1, Math.floor(((y - blob.y0) / blob.h) * GRID));
    for (let x = blob.x0; x <= blob.x1; x++) {
      const gx = Math.min(GRID - 1, Math.floor(((x - blob.x0) / blob.w) * GRID));
      const cell = gy * GRID + gx;
      counts[cell]++;
      if (labels[y * width + x] === blob.id) cells[cell]++;
    }
  }
  return Array.from(cells, (ink, i) => (counts[i] ? ink / counts[i] : 0));
}

/** Digits ranked by distance: shape, aspect, and height relative to the row (tells ٠ from ٥). */
function classifyGlyph(v: number[], aspect: number, relH: number): Candidate[] {
  const best = new Map<number, number>();
  for (const t of templates) {
    let d = 0;
    for (let i = 0; i < v.length; i++) d += (v[i] - t.v[i]) ** 2;
    d = Math.sqrt(d / v.length);
    d += 0.25 * Math.abs(Math.log(aspect / t.aspect)) + 0.6 * Math.abs(relH - t.relH);
    const seen = best.get(t.digit);
    if (seen === undefined || d < seen) best.set(t.digit, d);
  }
  return [...best]
    .map(([digit, distance]) => ({ digit, distance }))
    .sort((a, b) => a.distance - b.distance);
}

/** Smallest digit height (px) worth trying; smaller images are upscaled first. */
const MIN_DIGIT_H = 10;

/**
 * Rows of blobs that could be the number, left to right, each grown neighbour to neighbour from a
 * digit-sized anchor along the line it has followed so far, so a tilted photo still yields a row.
 */
function candidateRows(blobs: Labeled[], minLength = 12): Labeled[][] {
  const isDigitSized = (b: Blob) =>
    b.h >= MIN_DIGIT_H && b.h / b.w >= 0.7 && b.h / b.w <= 7 && b.area >= b.w * b.h * 0.12;
  const rows: Labeled[][] = [];
  const seen = new Set<number>();
  for (const anchor of blobs.filter(isDigitSized).sort((a, b) => b.h - a.h)) {
    if (seen.has(anchor.id)) continue;
    const H = anchor.h;
    const pool = blobs.filter(
      (b) =>
        b.h >= H * 0.18 &&
        b.h <= H * 1.35 &&
        b.w >= H * 0.12 &&
        b.w <= H * 1.6 &&
        Math.abs(b.cy - anchor.cy) <= H * 3,
    );
    const grow = (dir: 1 | -1) => {
      const out: Labeled[] = [];
      const used = new Set([anchor.id]);
      let last = anchor,
        ref = anchor,
        slope = 0;
      for (;;) {
        const next = pool
          .filter((b) => !used.has(b.id) && (dir > 0 ? b.cx > last.cx : b.cx < last.cx))
          .filter((b) => (dir > 0 ? b.x0 > last.x1 - H * 0.1 : b.x1 < last.x0 + H * 0.1))
          .filter((b) => (dir > 0 ? b.x0 - last.x1 : last.x0 - b.x1) <= H * 2.5)
          .filter((b) => Math.abs(b.cy - (ref.cy + slope * (b.cx - ref.cx))) <= H * 0.4)
          .sort((a, b) => (dir > 0 ? a.x0 - b.x0 : b.x1 - a.x1))[0];
        if (!next) return out;
        used.add(next.id);
        out.push(next);
        last = next;
        if (next.h >= H * 0.6) {
          if (next.cx !== anchor.cx) slope = (next.cy - anchor.cy) / (next.cx - anchor.cx);
          ref = next;
        }
      }
    };
    const row = [...grow(-1).reverse(), anchor, ...grow(1)];
    for (const b of row) if (b.h >= H * 0.8) seen.add(b.id);
    if (row.length >= minLength) rows.push(row);
  }
  return rows;
}

/** Cheap structural pruning per prefix; the full check (with the check digit) runs at the end. */
function plausiblePrefix(d: string): boolean {
  if (d.length >= 1 && d[0] !== '2' && d[0] !== '3') return false;
  if (d.length >= 5) {
    const month = Number(d.slice(3, 5));
    if (month < 1 || month > 12) return false;
  }
  if (d.length >= 7) {
    const day = Number(d.slice(5, 7));
    if (day < 1 || day > 31) return false;
  }
  return true;
}

/**
 * The most plausible valid number from per-glyph candidates: a beam over each glyph's top choices,
 * keeping prefixes the ID's structure allows, scored by total distance; the best full reading that
 * passes the check digit wins.
 */
function decodeNumber(ranked: Candidate[][], beamWidth = 64, perGlyph = 4) {
  let beam = [{ digits: '', score: 0 }];
  for (const choices of ranked) {
    const next: typeof beam = [];
    for (const state of beam) {
      for (const c of choices.slice(0, perGlyph)) {
        const digits = state.digits + c.digit;
        if (plausiblePrefix(digits)) next.push({ digits, score: state.score + c.distance });
      }
    }
    beam = next.sort((a, b) => a.score - b.score).slice(0, beamWidth);
    if (!beam.length) return null;
  }
  // The best reading must itself pass the check digit: a runner-up that happens to pass is a
  // guessed digit, and a guessed digit is a wrong record (a dropped read only costs typing).
  const best = beam[0];
  return isValidEgyptianId(best.digits) ? { id: best.digits, score: best.score } : null;
}

/** Images narrower than this are upscaled first: the digits must be ~20 px tall to read. */
const MIN_WIDTH = 1200;

/**
 * Mean per-glyph distance above which a reading is not offered. On real cards correct reads
 * scored 0.23–0.34; a blurred, worn back scored 0.47 with a wrong number. A dropped read costs
 * typing; a wrong one costs a wrong record.
 */
const MAX_MEAN_DISTANCE = 0.42;

/**
 * More marks than this is texture or a full page, not a strip with one number. The search grows
 * with the square of the marks and runs on the API's own thread, so such an exposure is skipped.
 */
const MAX_BLOBS = 700;

/** Ink thresholds tried: 160 rescues a light ٤ waist, 60 a washed-out photo. */
const THRESHOLDS = [100, 120, 140, 80, 160, 60];

export interface NumberRead {
  id: string;
  /** The number row's box, in the coordinates of the image passed in. */
  row: Blob;
  /** The row's tilt, in radians. */
  angle: number;
  meanDistance: number;
  votes: number;
}

interface Exposure {
  id: string;
  score: number;
  box: Blob;
  rowH: number;
  angle: number;
}

function variantsOf(img: Pixels, threshold: number) {
  const cc = components(inkMask(img, threshold), img.width, img.height);
  // Specks can never be a digit, nor ٠'s dot, at the size the row is read.
  cc.blobs = cc.blobs.filter((b) => b.area >= 6);
  if (cc.blobs.length > MAX_BLOBS) return [];
  const mergedLabels = cc.labels.slice();
  return [
    { blobs: cc.blobs, labels: cc.labels },
    {
      blobs: mergeStacked(
        cc.blobs.map((b) => ({ ...b })),
        mergedLabels,
        img.width,
      ),
      labels: mergedLabels,
    },
  ];
}

/** The best decode at one exposure, over both blob readings and every 14-glyph window. */
function readExposure(img: Pixels, threshold: number): Exposure | null {
  let best: Exposure | null = null;
  for (const { blobs, labels } of variantsOf(img, threshold)) {
    for (const row of candidateRows(blobs)) {
      for (let start = 0; start + 14 <= row.length; start++) {
        const glyphs = row.slice(start, start + 14);
        const rowH = percentile(
          glyphs.map((g) => g.h),
          0.75,
        );
        const ranked = glyphs.map((g) =>
          classifyGlyph(glyphVector(labels, img.width, g), g.h / g.w, g.h / rowH),
        );
        const decoded = decodeNumber(ranked);
        if (!decoded || decoded.score / 14 > MAX_MEAN_DISTANCE) continue;
        if (best && decoded.score >= best.score) continue;
        best = {
          id: decoded.id,
          score: decoded.score,
          box: bounds(glyphs),
          rowH,
          angle: tilt(glyphs),
        };
      }
    }
  }
  return best;
}

/**
 * The number on a card image, or null, by consensus across exposures: each ink threshold votes
 * for its best valid decode, and the number most exposures agree on wins. Stops once two agree
 * confidently.
 */
export function readNationalIdNumber(input: Pixels): NumberRead | null {
  const scale = input.width < MIN_WIDTH ? MIN_WIDTH / input.width : 1;
  const img = scale === 1 ? input : resize(input, scale);
  const reads: Exposure[] = [];
  for (const threshold of THRESHOLDS) {
    const read = readExposure(img, threshold);
    if (read) reads.push(read);
    const confident = reads.filter((r) => r.score / 14 < 0.36);
    if (confident.some((r, i) => confident.findIndex((o) => o.id === r.id) !== i)) break;
  }
  if (!reads.length) return null;
  const tally = new Map<string, { votes: number; best: Exposure }>();
  for (const r of reads) {
    const t = tally.get(r.id);
    if (!t) tally.set(r.id, { votes: 1, best: r });
    else {
      t.votes++;
      if (r.score < t.best.score) t.best = r;
    }
  }
  const winner = [...tally.values()].sort(
    (a, b) => b.votes - a.votes || a.best.score - b.best.score,
  )[0];
  return {
    id: winner.best.id,
    meanDistance: winner.best.score / 14,
    votes: winner.votes,
    angle: winner.best.angle,
    row: unscale(winner.best.box, scale),
  };
}

/** The row's tilt, from a least-squares line through its full-height glyphs' centres. */
function tilt(glyphs: Blob[]): number {
  const H = percentile(
    glyphs.map((g) => g.h),
    0.75,
  );
  const tall = glyphs.filter((g) => g.h >= H * 0.6);
  if (tall.length < 2) return 0;
  const n = tall.length;
  const mx = tall.reduce((a, g) => a + g.cx, 0) / n,
    my = tall.reduce((a, g) => a + g.cy, 0) / n;
  let num = 0,
    den = 0;
  for (const g of tall) {
    num += (g.cx - mx) * (g.cy - my);
    den += (g.cx - mx) ** 2;
  }
  return den ? Math.atan(num / den) : 0;
}

function unscale(b: Blob, scale: number): Blob {
  if (scale === 1) return b;
  const x0 = b.x0 / scale,
    y0 = b.y0 / scale,
    x1 = b.x1 / scale,
    y1 = b.y1 / scale;
  return {
    x0,
    y0,
    x1,
    y1,
    w: x1 - x0,
    h: y1 - y0,
    area: (x1 - x0) * (y1 - y0),
    cx: (x0 + x1) / 2,
    cy: (y0 + y1) / 2,
  };
}

/** Bilinear resize of RGBA pixels, used only to enlarge a small image. */
function resize(img: Pixels, scale: number): Pixels {
  const width = Math.round(img.width * scale),
    height = Math.round(img.height * scale);
  const out = new Uint8ClampedArray(width * height * 4);
  const src = img.data,
    sw = img.width,
    sh = img.height;
  for (let y = 0; y < height; y++) {
    const fy = Math.min(sh - 1, (y + 0.5) / scale - 0.5);
    const y0 = Math.max(0, Math.floor(fy)),
      y1 = Math.min(sh - 1, y0 + 1),
      ty = Math.max(0, fy - y0);
    for (let x = 0; x < width; x++) {
      const fx = Math.min(sw - 1, (x + 0.5) / scale - 0.5);
      const x0 = Math.max(0, Math.floor(fx)),
        x1 = Math.min(sw - 1, x0 + 1),
        tx = Math.max(0, fx - x0);
      for (let c = 0; c < 4; c++) {
        const a = src[(y0 * sw + x0) * 4 + c],
          b = src[(y0 * sw + x1) * 4 + c];
        const d = src[(y1 * sw + x0) * 4 + c],
          e = src[(y1 * sw + x1) * 4 + c];
        out[(y * width + x) * 4 + c] =
          (a * (1 - tx) + b * tx) * (1 - ty) + (d * (1 - tx) + e * tx) * ty;
      }
    }
  }
  return { width, height, data: out };
}

function percentile(values: number[], q: number): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}

function bounds(blobs: Blob[]): Blob {
  const x0 = Math.min(...blobs.map((b) => b.x0)),
    y0 = Math.min(...blobs.map((b) => b.y0));
  const x1 = Math.max(...blobs.map((b) => b.x1)),
    y1 = Math.max(...blobs.map((b) => b.y1));
  const w = x1 - x0 + 1,
    h = y1 - y0 + 1;
  return { x0, y0, x1, y1, w, h, area: w * h, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

/**
 * The expiry date on a card's back, «… حتى YYYY/MM/DD», from the pixels of its line. Tesseract is
 * not trusted here (it read ٢٠٢٤ as ٢٠٢٦ on a real back): a 10-glyph window shaped dddd/dd/dd is
 * read like the number, constrained to a real 20xx date, by consensus across exposures.
 */
export function readExpiryDate(input: Pixels): string | null {
  const scale = input.height < 90 ? 90 / input.height : 1;
  const img = scale === 1 ? input : resize(input, scale);
  const tally = new Map<string, { votes: number; score: number }>();
  for (const threshold of THRESHOLDS) {
    let best: { date: string; score: number } | null = null;
    for (const { blobs, labels } of variantsOf(img, threshold)) {
      for (const row of candidateRows(blobs, 10)) {
        for (let start = 0; start + 10 <= row.length; start++) {
          const glyphs = row.slice(start, start + 10);
          const rowH = percentile(
            glyphs.map((g) => g.h),
            0.75,
          );
          const isSlash = (g: Blob) => g.w / g.h <= 0.6 && g.h >= rowH * 0.7;
          if (!isSlash(glyphs[4]) || !isSlash(glyphs[7])) continue;
          const digits = glyphs.filter((_, i) => i !== 4 && i !== 7);
          const ranked = digits.map((g) =>
            classifyGlyph(glyphVector(labels, img.width, g), g.h / g.w, g.h / rowH),
          );
          const decoded = decodeDate(ranked);
          if (!decoded || decoded.score / 8 > MAX_MEAN_DISTANCE) continue;
          if (!best || decoded.score < best.score) best = decoded;
        }
      }
    }
    if (!best) continue;
    const t = tally.get(best.date) ?? { votes: 0, score: Infinity };
    tally.set(best.date, { votes: t.votes + 1, score: Math.min(t.score, best.score) });
    if ([...tally.values()].some((v) => v.votes >= 2 && v.score / 8 < 0.36)) break;
  }
  // A date has no check digit, so one exposure alone is not enough to offer it.
  const [best] = [...tally].sort((a, b) => b[1].votes - a[1].votes || a[1].score - b[1].score);
  return best && best[1].votes >= 2 ? best[0] : null;
}

/**
 * The date separate readings of a card's expiry agree on, or null. It has no check digit, so
 * readings that differ, or one more than ten years from `today`, are left for HR (§2).
 */
export function agreedExpiry(readings: (string | null)[], today = cairoDay()): string | null {
  const dates = [...new Set(readings.filter((read) => read !== null))];
  if (dates.length !== 1) return null;
  const date = new Date(dates[0]);
  return date >= yearsBefore(today, 10) && date <= yearsBefore(today, -10) ? dates[0] : null;
}

/** Best valid YYYYMMDD from eight glyphs' candidates: a 20xx year, a real month and day. */
function decodeDate(ranked: Candidate[][], beamWidth = 64, perGlyph = 4) {
  let beam = [{ digits: '', score: 0 }];
  for (const choices of ranked) {
    const next: typeof beam = [];
    for (const state of beam) {
      for (const c of choices.slice(0, perGlyph)) {
        const digits = state.digits + c.digit;
        if (plausibleDate(digits)) next.push({ digits, score: state.score + c.distance });
      }
    }
    beam = next.sort((a, b) => a.score - b.score).slice(0, beamWidth);
    if (!beam.length) return null;
  }
  const d = beam[0].digits;
  return { date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, score: beam[0].score };
}

function plausibleDate(d: string): boolean {
  if (d.length >= 1 && d[0] !== '2') return false;
  if (d.length >= 2 && d[1] !== '0') return false;
  if (d.length >= 6) {
    const month = Number(d.slice(4, 6));
    if (month < 1 || month > 12) return false;
  }
  if (d.length === 8) {
    const year = Number(d.slice(0, 4)),
      month = Number(d.slice(4, 6)),
      day = Number(d.slice(6, 8));
    const real = new Date(Date.UTC(year, month - 1, day));
    if (day < 1 || real.getUTCMonth() !== month - 1) return false;
  }
  return true;
}
