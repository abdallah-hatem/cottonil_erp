import type { Prisma } from '@prisma/client';
import { insertAudit } from './audit.repository';

// The caller supplies its transaction so the audit and mutation commit together.
export async function audit(
  tx: Prisma.TransactionClient,
  userId: string,
  action: string,
  recordId: string,
): Promise<void> {
  await insertAudit(tx, userId, action, recordId);
}
