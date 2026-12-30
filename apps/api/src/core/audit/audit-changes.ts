/** The fields an audit entry may describe, and how each is stored (an amount is in piastres). */
export interface AuditedFields {
  nameEn: string;
  nameAr: string;
  sortOrder: number;
  isActive: boolean;
  defaultAmount: number | null;
  /** What a user may do (§5): each grant and the super admin flag. */
  hr: boolean;
  payroll: boolean;
  accounting: boolean;
  superAdmin: boolean;
  /** Pay and insurance (the insurance number itself stays out of the trail). */
  basicSalary: number | null;
  allowances: number;
  insuranceStatus: string;
  insuredWage: number | null;
  /** An employee's last working day. */
  endDate: string | null;
  /** An incentive rule's worth and a violation's note. */
  basis: string;
  value: number;
  trigger: string;
  note: string | null;
}
const audited: readonly (keyof AuditedFields)[] = [
  'nameEn',
  'nameAr',
  'sortOrder',
  'isActive',
  'defaultAmount',
  'hr',
  'payroll',
  'accounting',
  'superAdmin',
  'basicSalary',
  'allowances',
  'insuranceStatus',
  'insuredWage',
  'endDate',
  'basis',
  'value',
  'trigger',
  'note',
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
 * What changed between two states of a list item, a company or a user's access (§1, §5). Only the fields above are ever read, so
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
