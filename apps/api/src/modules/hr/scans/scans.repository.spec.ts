import type { DatabaseService } from '../../../database/database.service';
import { ScansRepository } from './scans.repository';

function setup() {
  const tx = {
    scan: {
      findUnique: jest.fn().mockResolvedValue({ userId: 'owner' }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    audit: { create: jest.fn() },
  };
  const db = {
    $transaction: (callback: (client: typeof tx) => unknown) => callback(tx),
  } as unknown as DatabaseService;
  return { db, tx };
}

test('a foreign scan is inaccessible and stays intact', async () => {
  const { db, tx } = setup();
  await expect(new ScansRepository(db).discardScan('other', 'scan')).rejects.toMatchObject({
    status: 404,
  });
  expect(tx.scan.deleteMany).not.toHaveBeenCalled();
  expect(tx.audit.create).not.toHaveBeenCalled();
});

test('owner can cancel once and retry without duplicate audit', async () => {
  const { db, tx } = setup();
  await expect(new ScansRepository(db).discardScan('owner', 'scan')).resolves.toEqual({
    removed: true,
  });
  expect(tx.scan.deleteMany).toHaveBeenCalledWith({ where: { id: 'scan', userId: 'owner' } });
  tx.scan.findUnique.mockResolvedValue(null);
  tx.scan.deleteMany.mockResolvedValue({ count: 0 });
  await expect(new ScansRepository(db).discardScan('owner', 'scan')).resolves.toEqual({
    removed: true,
  });
  expect(tx.audit.create).toHaveBeenCalledTimes(1);
});
