import type { Prisma } from '@prisma/client';
import { auditChanges, type AuditedRecord } from './audit-changes';
import { findFirstAuditAt, insertAudit, type TenantActor } from './audit.repository';

export type { TenantActor } from './audit.repository';

// The caller supplies its transaction so the audit and mutation commit together.
export async function audit(
  tx: Prisma.TransactionClient,
  actor: TenantActor,
  action: string,
  recordId: string,
): Promise<void> {
  await insertAudit(tx, actor, action, recordId);
}

/** `audit` for an edit: also stores each changed field with its old and new value. */
export async function auditEdit(
  tx: Prisma.TransactionClient,
  actor: TenantActor,
  action: string,
  recordId: string,
  before: AuditedRecord,
  after: AuditedRecord,
): Promise<void> {
  await insertAudit(tx, actor, action, recordId, auditChanges(before, after));
}

/** When `action` was first recorded for `recordId` in the tenant, or null if it never was. */
export function firstAuditAt(
  db: Prisma.TransactionClient,
  tenantId: string,
  action: string,
  recordId: string,
): Promise<Date | null> {
  return findFirstAuditAt(db, tenantId, action, recordId);
}
