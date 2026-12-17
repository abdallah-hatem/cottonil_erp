export type IdentityField = 'fullName' | 'nationalId' | 'birthDate';
export type DocumentKind = 'nationalId' | 'nationalIdBack' | 'birthCertificate';

export interface ScanFieldsSource {
  fields: readonly { field: IdentityField; value: string | null }[];
}

export interface HireDraft {
  fullName: string;
  nationalId: string;
  birthDate: string;
  department: string;
  jobTitle: string;
  startDate: string;
}

export interface FieldConflict {
  field: IdentityField;
  nationalIdValue: string;
  birthCertificateValue: string;
  resolved: boolean;
}

export interface ReconcileState {
  values: HireDraft;
  touched: Partial<Record<keyof HireDraft, boolean>>;
  resolved: Partial<Record<IdentityField, boolean>>;
}

export interface ReconcileOutput {
  values: HireDraft;
  conflicts: Partial<Record<IdentityField, FieldConflict>>;
  matched: Partial<Record<IdentityField, boolean>>;
}

export type ValidationIssue = keyof HireDraft | 'conflicts' | 'confirmed';

export const emptyHireDraft: HireDraft = {
  fullName: '',
  nationalId: '',
  birthDate: '',
  department: '',
  jobTitle: '',
  startDate: '',
};

const identityFields: readonly IdentityField[] = ['fullName', 'nationalId', 'birthDate'];

export function normalizeDigits(value: string): string {
  return value.replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15));
}

function normalizeForCompare(field: IdentityField, value: string): string {
  const trimmed = value.trim();
  if (field === 'nationalId') return normalizeDigits(trimmed).replace(/\s+/g, '');
  if (field === 'fullName') return trimmed.replace(/\s+/g, ' ');
  return trimmed;
}

function extractField(scan: ScanFieldsSource | undefined, field: IdentityField): string | null {
  if (!scan) return null;
  const hit = scan.fields.find((item) => item.field === field);
  if (!hit || hit.value === null) return null;
  const trimmed = hit.value.trim();
  return trimmed ? trimmed : null;
}

export function reconcileSuggestions(
  state: ReconcileState,
  scans: Partial<Record<DocumentKind, ScanFieldsSource | undefined>>,
): ReconcileOutput {
  const nextValues: HireDraft = { ...state.values };
  const conflicts: Partial<Record<IdentityField, FieldConflict>> = {};
  const matched: Partial<Record<IdentityField, boolean>> = {};

  for (const field of identityFields) {
    const idVal = extractField(scans.nationalId, field);
    const certVal = extractField(scans.birthCertificate, field);

    if (idVal && certVal) {
      const idNorm = normalizeForCompare(field, idVal);
      const certNorm = normalizeForCompare(field, certVal);
      if (idNorm !== certNorm) {
        conflicts[field] = {
          field,
          nationalIdValue: idVal,
          birthCertificateValue: certVal,
          resolved: Boolean(state.resolved[field] || state.touched[field]),
        };
      } else {
        matched[field] = true;
        if (!state.touched[field]) {
          nextValues[field] = field === 'nationalId' ? idNorm : idVal;
        }
      }
    } else if (idVal || certVal) {
      const single = (idVal ?? certVal) as string;
      if (!state.touched[field]) {
        nextValues[field] = field === 'nationalId' ? normalizeForCompare(field, single) : single;
      }
    }
  }

  return { values: nextValues, conflicts, matched };
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function validateHireDraft(
  draft: HireDraft,
  conflicts: Partial<Record<IdentityField, FieldConflict>>,
  confirmed: boolean,
): { valid: boolean; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];
  const fullName = draft.fullName.trim();
  const nationalId = normalizeDigits(draft.nationalId.trim());
  const department = draft.department.trim();
  const jobTitle = draft.jobTitle.trim();

  if (!fullName || fullName.length > 150) issues.push('fullName');
  if (!/^[0-9]{14}$/.test(nationalId)) issues.push('nationalId');
  if (!isValidIsoDate(draft.birthDate.trim())) issues.push('birthDate');
  if (!department || department.length > 100) issues.push('department');
  if (!jobTitle || jobTitle.length > 100) issues.push('jobTitle');
  if (!isValidIsoDate(draft.startDate.trim())) issues.push('startDate');

  const hasUnresolvedConflict = Object.values(conflicts).some((c) => c && !c.resolved);
  if (hasUnresolvedConflict) issues.push('conflicts');
  if (!confirmed) issues.push('confirmed');

  return { valid: issues.length === 0, issues };
}

export function hirePayloadSignature(draft: HireDraft, scanIds: readonly string[]): string {
  return JSON.stringify([
    draft.fullName.trim(),
    normalizeDigits(draft.nationalId.trim()),
    draft.birthDate.trim(),
    draft.department.trim(),
    draft.jobTitle.trim(),
    draft.startDate.trim(),
    [...scanIds].sort(),
  ]);
}

export function nextIdempotencyKey(
  currentKey: string | null,
  lastSignature: string | null,
  currentSignature: string,
  generateUuid: () => string,
): { key: string; signature: string } {
  if (currentKey && lastSignature === currentSignature) {
    return { key: currentKey, signature: currentSignature };
  }
  return { key: generateUuid(), signature: currentSignature };
}
