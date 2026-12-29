import type { Prisma } from '@prisma/client';
import type { AuditChange } from './audit-changes';

/** Who did it: the user, in their tenant. A `Session` is one. */
export interface TenantActor {
  tenantId: string;
  userId: string;
}

export function insertAudit(
  tx: Prisma.TransactionClient,
  { tenantId, userId }: TenantActor,
  action: string,
  recordId: string,
  changes?: AuditChange[],
) {
  return tx.audit.create({ data: { tenantId, userId, action, recordId, changes } });
}

/** When `action` was first recorded for `recordId` in the tenant, or null if it never was. */
export async function findFirstAuditAt(
  db: Prisma.TransactionClient,
  tenantId: string,
  action: string,
  recordId: string,
): Promise<Date | null> {
  const row = await db.audit.findFirst({
    where: { tenantId, action, recordId },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true },
  });
  return row?.createdAt ?? null;
}
