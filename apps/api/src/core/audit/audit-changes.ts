/** The fields an audit entry may describe, and how each is stored (an amount is in piastres). */
export interface AuditedFields {
  nameEn: string;
  nameAr: string;
  sortOrder: number;
  isActive: boolean;
  defaultAmount: number | null;
}
const audited: readonly (keyof AuditedFields)[] = [
  'nameEn',
  'nameAr',
  'sortOrder',
  'isActive',
  'defaultAmount',
];

/** One changed field with its old and new value (the school ERP's audit shape). */
export type AuditChange = {
  [K in keyof AuditedFields]: { field: K; before: AuditedFields[K]; after: AuditedFields[K] };
}[keyof AuditedFields];

/** Fields that identify a person or open an account: a record carrying one does not compile here. */
type Identity =
  'fullName' | 'nationalId' | 'birthDate' | 'displayName' | 'email' | 'password' | 'passwordHash';
export type AuditedRecord = Partial<AuditedFields> & { [K in Identity]?: never };

/**
 * What changed between two states of a list item (§1). Only the fields above are ever read, so
 * anything else on the records stays out of the trail even if a caller casts its way past the type.
 */
export function auditChanges(before: AuditedRecord, after: AuditedRecord): AuditChange[] {
  return audited
    .filter((field) => before[field] !== after[field])
    .map((field) => ({
      field,
      before: before[field] ?? null,
      after: after[field] ?? null,
    })) as AuditChange[];
}
