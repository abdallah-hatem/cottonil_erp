/**
 * A PDF upload, rendered to JPEG pages in the browser so the scanner reads it like a photo: the API
 * accepts JPEG and PNG only. Loaded with a dynamic `import()`, so pdf.js stays out of every chunk
 * but the one the first PDF upload fetches.
 */

/** A scanned ID can put its front and back on two pages; nothing here needs more. */
const MAX_PAGES = 2;
/** Wide enough for the OCR to read the card's print (~300 dpi on an A4 page), no wider. */
const TARGET_WIDTH = 2400;

export const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

/** The PDF's first pages as JPEG files, in page order. Throws when the PDF cannot be read. */
export async function pdfPages(file: File): Promise<File[]> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
  ).toString();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  try {
    const pages: File[] = [];
    const base = file.name.replace(/\.pdf$/i, '');
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
      const page = await doc.getPage(n);
      const { width } = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(4, TARGET_WIDTH / width) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('No 2D canvas');
      // A transparent page would turn black in a JPEG.
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: context, viewport }).promise;
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.9),
      );
      if (!blob) throw new Error('Could not render the page');
      pages.push(new File([blob], `${base}-${n}.jpg`, { type: 'image/jpeg' }));
    }
    if (!pages.length) throw new Error('Empty PDF');
    return pages;
  } finally {
    await doc.destroy();
  }
}

/** Over this the API refuses an upload (8 MiB). */
const MAX_BYTES = 8 * 1024 * 1024;

/**
 * A photo the scanner takes as it is (JPEG or PNG within the limit), or one re-encoded here as
 * JPEG: WebP, HEIC where the browser decodes it, or a phone photo over 8 MiB, scaled to at most
 * 2400 px. Throws when the browser cannot decode the image.
 */
export async function scannableImage(file: File): Promise<File> {
  if (/^image\/(jpeg|png)$/.test(file.type) && file.size <= MAX_BYTES) return file;
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, TARGET_WIDTH / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No 2D canvas');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.9),
  );
  if (!blob) throw new Error('Could not encode the image');
  return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
}
