import { test, expect, type Page, type Route } from '@playwright/test';
import { submitSignIn } from './support/sign-in';
import { a4, cardPicture, cardSize, pdfOf, type Picture } from './support/pdf';
import {
  refusal,
  routeScanDeletes,
  scanRead,
  upload,
  uploadedKind,
  type Kind,
} from './support/scans';

/** PDF documents on the new-hire form (business §2, 2026-12-28). Synthetic cards only. */

const green = '#cfe6d2';
const blue = '#cfd8ee';

async function openForm(page: Page) {
  await page.goto('/en/hr/employees');
  await page.getByLabel('Email').fill('hr@cottonil.example');
  await page.getByLabel('Password').fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(page, page.getByRole('button', { name: 'Sign in' }));
  await expect(page.locator('section[aria-busy=false]')).toBeVisible();
  await page.goto('/en/hr/employees/new');
  await expect(page.getByRole('heading', { name: 'Register new hire', level: 1 })).toBeVisible();
}

async function choosePdf(page: Page, buffer: Buffer, name = 'scan.pdf') {
  await page
    .locator('input[type=file]')
    .setInputFiles({ name, mimeType: 'application/pdf', buffer });
}

/** The card at its printed size on an A4 page, `y` units from the top. */
async function onPage(page: Page, ground: string, y: number): Promise<Picture> {
  return { ...(await cardPicture(page, ['Sample card'], ground)), x: 170, y, ...cardSize };
}

interface Sent {
  kind: Kind;
  width: number;
  height: number;
  /** The picture's ground colour tells which card it is. */
  ground: 'green' | 'blue' | 'other';
}

/** The picture in a routed scan upload. */
async function pictureIn(page: Page, route: Route): Promise<Sent> {
  const body = route.request().postDataBuffer()!;
  expect(body.includes('%PDF')).toBe(false);
  const start = body.indexOf(Buffer.from('ffd8ff', 'hex'));
  const jpeg = body.subarray(start, body.lastIndexOf(Buffer.from('ffd9', 'hex')) + 2);
  const seen = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = 'data:image/jpeg;base64,' + base64;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const at = [Math.round(image.width * 0.5), Math.round(image.height * 0.8)] as const;
    const [, g, b] = ctx.getImageData(...at, 1, 1).data;
    return { width: image.width, height: image.height, g, b };
  }, jpeg.toString('base64'));
  const ground = seen.g > seen.b + 10 ? 'green' : seen.b > seen.g + 10 ? 'blue' : 'other';
  return { kind: uploadedKind(route), width: seen.width, height: seen.height, ground };
}

/** Answers every scan and records which picture was sent for which document. */
async function recordScans(page: Page): Promise<Sent[]> {
  const sent: Sent[] = [];
  await routeScanDeletes(page);
  await page.route('**/api/v1/hr/scans', async (route) => {
    const kind = uploadedKind(route);
    // A plain photo from `upload` is a PNG: only its kind matters.
    const png = route.request().postDataBuffer()!.includes('image/png');
    sent.push(png ? { kind, width: 0, height: 0, ground: 'other' } : await pictureIn(page, route));
    await route.fulfill(
      scanRead(kind, { fullName: kind === 'nationalIdBack' ? null : 'Sara Adel' }),
    );
  });
  return sent;
}

const tab = (page: Page, name: RegExp) => page.getByRole('tab', { name });
const byKind = (sent: Sent[]) => Object.fromEntries(sent.map((s) => [s.kind, s.ground]));

test('A card scanned on an A4 page is read by the real scanner', async ({ page }, info) => {
  await openForm(page);
  const card = await cardPicture(page, [
    'Name: Youssef Mahmoud Hassan',
    'National ID: 29805140100428',
    'DOB: 1998-05-14',
  ]);
  await choosePdf(page, pdfOf([[{ ...card, x: 170, y: 90, ...cardSize }]]));
  await expect(page.getByLabel('National ID (14 digits)')).toHaveValue('29805140100428', {
    timeout: 30000,
  });
  await expect(page.getByLabel('Full name')).toHaveValue('Youssef Mahmoud Hassan');
  await expect(page.getByAltText('ID card · front preview')).toBeVisible();
  await page.screenshot({ path: info.outputPath('new-hire-pdf.jpg'), fullPage: true });
});

test('Both sides of a card, on one page or two, fill front and back', async ({ page }) => {
  await openForm(page);
  const sent = await recordScans(page);
  const front = await onPage(page, green, 80);
  const back = await onPage(page, blue, 320);

  for (const pages of [[[front, back]], [[front], [back]]]) {
    sent.length = 0;
    await page.reload();
    await choosePdf(page, pdfOf(pages));
    await expect.poll(() => sent.length).toBe(2);
    expect(byKind(sent)).toEqual({ nationalId: 'green', nationalIdBack: 'blue' });
    // The paper around the card is gone and the print is large.
    for (const { width, height } of sent) {
      expect(width / height).toBeGreaterThan(1.45);
      expect(width / height).toBeLessThan(1.75);
      expect(width).toBeGreaterThan(1500);
    }
    await expect(tab(page, /back/)).toContainText('Scanned');
  }

  // Chosen on the back's tab, the same file gives the back its second card.
  sent.length = 0;
  await page.reload();
  await tab(page, /back/).click();
  await choosePdf(page, pdfOf([[front, back]]));
  await expect.poll(() => sent.length).toBe(2);
  expect(byKind(sent)).toEqual({ nationalId: 'green', nationalIdBack: 'blue' });
});

test('A PDF with the back first ends with each side in its place', async ({ page }) => {
  await openForm(page);
  await routeScanDeletes(page);
  const asked: string[] = [];
  // Green is the front, blue the back; each is read only in its own place.
  await page.route('**/api/v1/hr/scans', async (route) => {
    const { kind, ground } = await pictureIn(page, route);
    asked.push(`${kind} ${ground}`);
    const right = (kind === 'nationalId') === (ground === 'green');
    if (right) return route.fulfill(scanRead(kind, { nationalId: '29806170104513' }));
    return route.fulfill(
      kind === 'nationalId'
        ? scanRead(kind, { fullName: 'Stray Mark' })
        : refusal(422, 'UNREADABLE_IMAGE'),
    );
  });
  await choosePdf(page, pdfOf([[await onPage(page, blue, 80)], [await onPage(page, green, 80)]]));
  await expect(page.getByLabel('National ID (14 digits)')).toHaveValue('29806170104513');
  await expect(tab(page, /front/)).toContainText('Scanned');
  await expect(tab(page, /back/)).toContainText('Scanned');
  await expect(page.getByLabel('Full name')).toHaveValue('');
  expect(asked.sort()).toEqual([
    'nationalId blue',
    'nationalId green',
    'nationalIdBack blue',
    'nationalIdBack green',
  ]);
});

test('When neither order gives a number, the first is kept with the name it read', async ({
  page,
}) => {
  await openForm(page);
  await routeScanDeletes(page);
  let asked = 0;
  await page.route('**/api/v1/hr/scans', async (route) => {
    const { kind, ground } = await pictureIn(page, route);
    asked += 1;
    return route.fulfill(
      kind === 'nationalId' && ground === 'green'
        ? scanRead(kind, { fullName: 'Sara Adel' })
        : refusal(422, 'UNREADABLE_IMAGE'),
    );
  });
  await choosePdf(page, pdfOf([[await onPage(page, green, 80), await onPage(page, blue, 320)]]));
  await expect(tab(page, /back/)).toContainText('Scan failed');
  await expect(page.getByLabel('Full name')).toHaveValue('Sara Adel');
  expect(asked).toBe(4);
});

test('A document already in place is kept; a failed file does not count as one', async ({
  page,
}) => {
  await openForm(page);
  const sent = await recordScans(page);
  const both = pdfOf([[await onPage(page, green, 80), await onPage(page, blue, 320)]]);
  for (const [filled, chosen, kind, ground] of [
    [/back/, /front/, 'nationalId', 'green'],
    [/front/, /back/, 'nationalIdBack', 'blue'],
  ] as const) {
    await page.reload();
    await tab(page, filled).click();
    await upload(page, 'kept.png');
    await expect(tab(page, filled)).toContainText('Scanned');
    sent.length = 0;
    await tab(page, chosen).click();
    await choosePdf(page, both);
    await expect(tab(page, chosen)).toContainText('Scanned');
    expect(byKind(sent)).toEqual({ [kind]: ground });
  }

  await page.reload();
  await tab(page, /back/).click();
  await choosePdf(page, Buffer.from('not a pdf'));
  await expect(tab(page, /back/)).toContainText('Scan failed');
  sent.length = 0;
  await tab(page, /front/).click();
  await choosePdf(page, both);
  await expect(tab(page, /back/)).toContainText('Scanned');
  expect(byKind(sent)).toEqual({ nationalId: 'green', nationalIdBack: 'blue' });
});

test('A certificate PDF gives its first page only', async ({ page }) => {
  await openForm(page);
  const sent = await recordScans(page);
  const full = (ground: string) =>
    cardPicture(page, ['Certificate'], ground).then((p) => [{ ...p, x: 0, y: 0, ...a4 }]);
  await tab(page, /Birth certificate/).click();
  await choosePdf(page, pdfOf([await full(green), await full(blue)]));
  await expect(tab(page, /Birth certificate/)).toContainText('Scanned');
  expect(byKind(sent)).toEqual({ birthCertificate: 'green' });
  // The page is the document: nothing is cut away.
  expect(sent[0].height).toBe(2400);
});

test('A PDF that cannot be used says why, sends nothing, and another file still works', async ({
  page,
}) => {
  await openForm(page);
  const sent = await recordScans(page);
  const alert = page.locator('main [role="alert"]');
  const good = pdfOf([[await onPage(page, green, 80)]]);
  // An encryption entry pdf.js cannot open without the password.
  const locked = Buffer.from(
    good
      .toString('latin1')
      .replace(
        '/Root 1 0 R',
        `/Root 1 0 R /ID [<${'00'.repeat(16)}> <${'00'.repeat(16)}>] /Encrypt << /Filter /Standard /V 1 /R 2 /P -4 /O <${'11'.repeat(32)}> /U <${'22'.repeat(32)}> >>`,
      ),
    'latin1',
  );
  const sliver = pdfOf([[]], { width: 3, height: 14400 });
  for (const bad of [Buffer.from('not a pdf'), locked, pdfOf([[]]), sliver]) {
    await choosePdf(page, bad);
    await expect(alert).toContainText('Could not open this PDF');
    await expect(tab(page, /front/)).toContainText('Scan failed');
  }
  await choosePdf(page, Buffer.concat([good, Buffer.alloc(8 * 1024 * 1024)]));
  await expect(alert).toContainText('8 MiB');
  expect(sent).toEqual([]);

  await choosePdf(page, good);
  await expect(page.getByLabel('Full name')).toHaveValue('Sara Adel');
  await expect(alert).toHaveCount(0);
});

test('Confirm waits while a PDF opens, and leaving the page sends nothing', async ({ page }) => {
  await openForm(page);
  const sent = await recordScans(page);
  // Holds pdf.js's worker back, so the PDF stays open until released.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/pdf\.worker/, async (route) => {
    await held;
    await route.continue();
  });
  const pdf = pdfOf([[await onPage(page, green, 80)]]);
  await choosePdf(page, pdf);
  await expect(tab(page, /front/)).toContainText('Scanning');
  await expect(page.getByRole('button', { name: 'Confirm hire' })).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { name: 'Employees', level: 1 })).toBeVisible();
  release();
  // A later PDF on the same page load is the only one sent.
  await page.getByRole('link', { name: 'New hire' }).click();
  await tab(page, /Birth certificate/).click();
  await choosePdf(page, pdf);
  await expect(tab(page, /Birth certificate/)).toContainText('Scanned');
  expect(sent.map((s) => s.kind)).toEqual(['birthCertificate']);
});

test('When the PDF reader cannot be fetched, Retry opens the same file', async ({ page }) => {
  await openForm(page);
  await recordScans(page);
  await page.route(/pdf\.worker/, (route) => route.abort('failed'));
  await choosePdf(page, pdfOf([[await onPage(page, green, 80)]]));
  await expect(page.locator('main [role="alert"]')).toContainText('upload failed');
  await page.unroute(/pdf\.worker/);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByLabel('Full name')).toHaveValue('Sara Adel');
});
