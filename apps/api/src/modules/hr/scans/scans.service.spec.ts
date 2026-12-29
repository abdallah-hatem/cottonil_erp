import { maxScansPerHire } from '@cottonil/shared';
import * as ocr from './ocr';
import type { ScansRepository } from './scans.repository';
import { ScansService } from './scans.service';

const image = { buffer: Buffer.from([1]), mimetype: 'image/png' } as Express.Multer.File;

function service() {
  const scans = {
    registerScan: jest.fn(async () => ({
      scanId: '00000000-0000-4000-8000-000000000001',
      expiresAt: new Date(),
    })),
  } as unknown as ScansRepository;
  return new ScansService(scans);
}

const actor = { tenantId: 'tenant', userId: 'user' };

afterEach(() => jest.restoreAllMocks());

test("one hire's three documents scan together; a fourth at once gets 429 SCAN_BUSY", async () => {
  const pending: (() => void)[] = [];
  jest.spyOn(ocr, 'recognizeImage').mockImplementation(
    () =>
      new Promise((resolve) => {
        pending.push(() => resolve([]));
      }),
  );
  const svc = service();
  const kinds = ['nationalId', 'nationalIdBack', 'birthCertificate'] as const;
  expect(kinds).toHaveLength(maxScansPerHire);

  const running = kinds.map((kind) => svc.create(actor, kind, image));
  await expect(svc.create(actor, 'nationalId', image)).rejects.toMatchObject({
    status: 429,
    message: 'SCAN_BUSY',
  });

  pending.forEach((finish) => finish());
  await expect(Promise.all(running)).resolves.toHaveLength(3);
  // A slot frees once a scan finishes.
  jest.spyOn(ocr, 'recognizeImage').mockResolvedValue([]);
  await expect(svc.create(actor, 'nationalId', image)).resolves.toMatchObject({
    kind: 'nationalId',
  });
});
