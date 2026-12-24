import type { Prisma } from '@prisma/client';
import { auditChanges, type AuditedRecord } from './audit-changes';
import { findFirstAuditAt, insertAudit } from './audit.repository';

// The caller supplies its transaction so the audit and mutation commit together.
export async function audit(
  tx: Prisma.TransactionClient,
  userId: string,
  action: string,
  recordId: string,
): Promise<void> {
  await insertAudit(tx, userId, action, recordId);
}

/** `audit` for an edit: also stores each changed field with its old and new value. */
export async function auditEdit(
  tx: Prisma.TransactionClient,
  userId: string,
  action: string,
  recordId: string,
  before: AuditedRecord,
  after: AuditedRecord,
): Promise<void> {
  await insertAudit(tx, userId, action, recordId, auditChanges(before, after));
}

/** When `action` was first recorded for `recordId`, or null if it never was. */
export function firstAuditAt(
  db: Prisma.TransactionClient,
  action: string,
  recordId: string,
): Promise<Date | null> {
  return findFirstAuditAt(db, action, recordId);
}
