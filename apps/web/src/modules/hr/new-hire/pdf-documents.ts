import type { PDFPageProxy } from 'pdfjs-dist';

/**
 * Pictures of the documents in a PDF, drawn in the browser: the scan API takes JPEG and PNG only.
 * pdf.js loads with the first PDF, so no other visit downloads it.
 */

/** The scanner shrinks anything longer than this, in pixels. */
const longestSide = 2400;
/** PDF units are 1/72 inch: 600 dpi, past which a scan holds no more detail. */
const maxScale = 600 / 72;
/** The page is searched for documents on a drawing this wide. */
const searchWidth = 420;
/** Keeps a freakishly long page from asking for a giant drawing. */
const searchHeight = 1200;
/** A4 at 600 dpi is 35 million pixels; a larger image is left out rather than exhausting memory. */
const maxImagePixels = 60_000_000;
/** Milliseconds before HR is told the PDF cannot be used. */
const openWithin = 60_000;
/** How far a colour must be from the paper's to count as part of a document. */
const inkDifference = 14;
/** Marks closer than this (in search pixels, about 4 mm on A4) belong together. */
const joinDistance = 8;

/** Part of a page, as fractions of its width and height. */
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

const wholePage: Box = { left: 0, top: 0, right: 1, bottom: 1 };

function around(boxes: readonly Box[]): Box {
  return {
    left: Math.min(...boxes.map((b) => b.left)),
    top: Math.min(...boxes.map((b) => b.top)),
    right: Math.max(...boxes.map((b) => b.right)),
    bottom: Math.max(...boxes.map((b) => b.bottom)),
  };
}

/** The colour most of the page's edge has, per channel: the paper. */
function paperColour({ data, width, height }: ImageData): number[] {
  return [0, 1, 2].map((channel) => {
    const edge: number[] = [];
    for (let x = 0; x < width; x++)
      edge.push(data[x * 4 + channel], data[((height - 1) * width + x) * 4 + channel]);
    for (let y = 0; y < height; y++)
      edge.push(data[y * width * 4 + channel], data[(y * width + width - 1) * 4 + channel]);
    return edge.sort((a, b) => a - b)[edge.length >> 1];
  });
}

/** The groups of marks on the paper, leaving out specks. */
function markedAreas(image: ImageData, paper: readonly number[]): Box[] {
  const { data, width, height } = image;
  const marked = new Uint8Array(width * height);
  for (let i = 0; i < marked.length; i++)
    if (paper.some((value, c) => Math.abs(data[i * 4 + c] - value) > inkDifference)) marked[i] = 1;

  const areas: Box[] = [];
  const queue: number[] = [];
  for (let start = 0; start < marked.length; start++) {
    if (!marked[start]) continue;
    marked[start] = 0;
    queue.push(start);
    let [left, top, right, bottom, count] = [width, height, 0, 0, 0];
    while (queue.length) {
      const at = queue.pop()!;
      const x = at % width;
      const y = (at - x) / width;
      count += 1;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
      const lastX = Math.min(width - 1, x + joinDistance);
      const lastY = Math.min(height - 1, y + joinDistance);
      for (let ny = Math.max(0, y - joinDistance); ny <= lastY; ny++)
        for (let nx = Math.max(0, x - joinDistance); nx <= lastX; nx++) {
          const next = ny * width + nx;
          if (!marked[next]) continue;
          marked[next] = 0;
          queue.push(next);
        }
    }
    if (count > 12)
      areas.push({
        left: left / width,
        top: top / height,
        right: right / width,
        bottom: bottom / height,
      });
  }
  return areas;
}

/** Wide like an ID card, and at least a third of the page's width. */
function cardShaped(box: Box, pageRatio: number): boolean {
  const width = box.right - box.left;
  const ratio = (width * pageRatio) / (box.bottom - box.top);
  return width > 0.3 && ratio > 1.25 && ratio < 2.1;
}

function draw(page: PDFPageProxy, box: Box, scale: number) {
  const full = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round((box.right - box.left) * full.width));
  canvas.height = Math.max(1, Math.round((box.bottom - box.top) * full.height));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('No 2D canvas');
  // `print` keeps drawing when HR looks at another browser tab meanwhile.
  const drawn = page.render({
    canvasContext: context,
    viewport: page.getViewport({
      scale,
      offsetX: -box.left * full.width,
      offsetY: -box.top * full.height,
    }),
    background: '#fff',
    intent: 'print',
  }).promise;
  return drawn.then(() => ({ canvas, context }));
}

const sameSize = (a: Box, b: Box) => {
  const ratio = (a.right - a.left) / (b.right - b.left);
  return ratio > 0.75 && ratio < 1.33;
};
const sizeOf = (box: Box) => (box.right - box.left) * (box.bottom - box.top);

/** A scanner's dark strip along the page's edge. */
const edgeStrip = (box: Box) =>
  (box.left < 0.01 || box.top < 0.01 || box.right > 0.99 || box.bottom > 0.99) &&
  Math.min(box.right - box.left, box.bottom - box.top) < 0.04;

/** Blank paper: light, and white or grey. A desk, or most photos, is not. */
const isPaper = (colour: readonly number[]) =>
  Math.min(...colour) >= 180 && Math.max(...colour) - Math.min(...colour) <= 20;

/**
 * Keeps faint edges the search did not see. Never for a card: the scanner finds its print by its
 * place on the card, so paper around it stops the back being read.
 */
const withMargin = (box: Box): Box => ({
  left: Math.max(0, box.left - 0.008),
  top: Math.max(0, box.top - 0.006),
  right: Math.min(1, box.right + 0.008),
  bottom: Math.min(1, box.bottom + 0.006),
});

/**
 * Where the documents are on a page. A page that is itself the document (a photo saved as PDF)
 * stays whole: cutting into it could drop part of what is printed.
 */
async function documentsOn(page: PDFPageProxy, cards: boolean): Promise<Box[]> {
  const { width, height } = page.getViewport({ scale: 1 });
  const scale = Math.min(searchWidth / width, searchHeight / height);
  const { canvas, context } = await draw(page, wholePage, scale);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const paper = paperColour(image);
  const areas = markedAreas(image, paper);
  if (!areas.length) return [];
  const inner = areas.filter((area) => !edgeStrip(area));
  if (!isPaper(paper) || !inner.length) return [wholePage];
  if (cards) {
    const found = inner.filter((area) => cardShaped(area, width / height));
    // Anything else of size means these are parts of one document, not two cards.
    const rest = inner.filter((area) => !found.includes(area) && sizeOf(area) > 0.01);
    if (found.length === 2 && !rest.length && sameSize(found[0], found[1]))
      return found.sort((a, b) => a.top - b.top);
  }
  // Dust beside a card is not part of it; on a certificate a small mark may be print.
  const large = inner.filter((area) => sizeOf(area) > 0.01);
  const all = around(cards && large.length ? large : inner);
  const fillsPage = all.right - all.left > 0.7 && all.bottom - all.top > 0.7;
  if (fillsPage) return [wholePage];
  return [cards ? all : withMargin(all)];
}

async function photograph(page: PDFPageProxy, box: Box, name: string): Promise<File> {
  const { width, height } = page.getViewport({ scale: 1 });
  const longest = Math.max((box.right - box.left) * width, (box.bottom - box.top) * height);
  const { canvas } = await draw(page, box, Math.min(maxScale, longestSide / longest));
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.92),
  );
  if (!blob) throw new Error('Could not draw the page');
  return new File([blob], name, { type: 'image/jpeg' });
}

/** The PDF itself cannot be used: damaged, locked with a password, blank or endless to draw. */
export class UnusablePdf extends Error {}

/** pdf.js, or an error that is not about the PDF when it cannot be fetched. */
async function loadPdfJs() {
  const workerSrc = new URL(
    'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
    import.meta.url,
  ).toString();
  // Fetched here first: pdf.js reports a missing worker like a bad file.
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    // eslint-disable-next-line cottonil-forms/no-raw-fetch -- the app's own script, not the API
    fetch(workerSrc),
  ]);
  if (!worker.ok) throw new Error('No PDF worker');
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  return pdfjs;
}

/**
 * The documents in a PDF as pictures, in order: up to two for an ID card (`cards`), else one.
 * Throws `UnusablePdf` when the file is at fault.
 */
export async function pdfDocuments(file: File, cards: boolean): Promise<File[]> {
  const pdfjs = await loadPdfJs();
  const loading = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
    maxImageSize: maxImagePixels,
  });
  const wanted = cards ? 2 : 1;
  const name = file.name.replace(/\.pdf$/i, '');
  const pictures = async () => {
    const pdf = await loading.promise;
    const found: File[] = [];
    for (let n = 1; n <= Math.min(pdf.numPages, wanted) && found.length < wanted; n++) {
      const page = await pdf.getPage(n);
      for (const box of (await documentsOn(page, cards)).slice(0, wanted - found.length))
        found.push(await photograph(page, box, `${name}-${found.length + 1}.jpg`));
    }
    return found;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Too long')), openWithin);
  });
  try {
    const found = await Promise.race([pictures(), tooLong]);
    if (!found.length) throw new Error('Blank PDF');
    return found;
  } catch (error) {
    throw new UnusablePdf(String(error));
  } finally {
    clearTimeout(timer);
    void loading.destroy();
  }
}
