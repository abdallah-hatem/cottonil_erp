import type { DatabaseService } from '../../../database/database.service';
import { ScansRepository } from './scans.repository';

const owner = { tenantId: 'tenant', userId: 'owner' };

function setup() {
  const tx = {
    scan: {
      findUnique: jest.fn().mockResolvedValue({ ...owner }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    audit: { create: jest.fn() },
  };
  const db = {
    $transaction: (callback: (client: typeof tx) => unknown) => callback(tx),
  } as unknown as DatabaseService;
  return { db, tx };
}

test.each([
  ['another user', { tenantId: 'tenant', userId: 'other' }],
  ['the same user id in another tenant', { tenantId: 'elsewhere', userId: 'owner' }],
])('a foreign scan (%s) is inaccessible and stays intact', async (_, actor) => {
  const { db, tx } = setup();
  await expect(new ScansRepository(db).discardScan(actor, 'scan')).rejects.toMatchObject({
    status: 404,
  });
  expect(tx.scan.deleteMany).not.toHaveBeenCalled();
  expect(tx.audit.create).not.toHaveBeenCalled();
});

test('owner can cancel once and retry without duplicate audit', async () => {
  const { db, tx } = setup();
  await expect(new ScansRepository(db).discardScan(owner, 'scan')).resolves.toEqual({
    removed: true,
  });
  expect(tx.scan.deleteMany).toHaveBeenCalledWith({ where: { id: 'scan', ...owner } });
  tx.scan.findUnique.mockResolvedValue(null);
  tx.scan.deleteMany.mockResolvedValue({ count: 0 });
  await expect(new ScansRepository(db).discardScan(owner, 'scan')).resolves.toEqual({
    removed: true,
  });
  expect(tx.audit.create).toHaveBeenCalledTimes(1);
});
