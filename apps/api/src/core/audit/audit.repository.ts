import type { Prisma } from '@prisma/client';
import type { AuditChange } from './audit-changes';
export function insertAudit(
  tx: Prisma.TransactionClient,
  userId: string,
  action: string,
  recordId: string,
  changes?: AuditChange[],
) {
  return tx.audit.create({ data: { userId, action, recordId, changes } });
}

/** When `action` was first recorded for `recordId`, or null if it never was. */
export async function findFirstAuditAt(
  db: Prisma.TransactionClient,
  action: string,
  recordId: string,
): Promise<Date | null> {
  const row = await db.audit.findFirst({
    where: { action, recordId },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true },
  });
  return row?.createdAt ?? null;
}
