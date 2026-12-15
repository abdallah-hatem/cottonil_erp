import type { Prisma } from '@prisma/client';
export function audit(
  tx: Prisma.TransactionClient,
  userId: string,
  action: string,
  recordId: string,
) {
  return tx.audit.create({ data: { userId, action, recordId } });
}
