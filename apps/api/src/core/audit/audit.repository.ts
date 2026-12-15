import type { Prisma } from '@prisma/client';
export function insertAudit(
  tx: Prisma.TransactionClient,
  userId: string,
  action: string,
  recordId: string,
) {
  return tx.audit.create({ data: { userId, action, recordId } });
}
