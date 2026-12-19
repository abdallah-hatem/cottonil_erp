export type IdentityField = 'fullName' | 'nationalId' | 'birthDate';
export type DocumentKind = 'nationalId' | 'nationalIdBack' | 'birthCertificate';

export interface ScanFieldsSource {
  fields: readonly { field: IdentityField; value: string | null }[];
}

export interface HireDraft {
  fullName: string;
  nationalId: string;
  birthDate: string;
  /** The chosen department's id (§4), '' until one is chosen. */
  departmentId: string;
  jobTitle: string;
  startDate: string;
}

/** One reading of a field: which document said it, and what it said. */
export interface ConflictSource {
  kind: DocumentKind;
  value: string;
}

/**
 * A field the scanned documents disagree on. `values` holds one entry per document that read the
 * field (2–3 entries, at least 2 distinct after normalising), agreeing documents included, in the
 * order front, back, birth certificate.
 */
export interface FieldConflict {
  field: IdentityField;
  values: ConflictSource[];
  resolved: boolean;
}

export interface ReconcileState {
  values: HireDraft;
  touched: Partial<Record<keyof HireDraft, boolean>>;
  /**
   * Per identity field, the normalised values HR had in front of them when they last picked or
   * typed a value. A conflict counts as resolved only while every disagreeing value is among them,
   * so a later scan that brings a new value reopens it.
   */
  resolved: Partial<Record<IdentityField, readonly string[]>>;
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
  departmentId: '',
  jobTitle: '',
  startDate: '',
};

const identityFields: readonly IdentityField[] = ['fullName', 'nationalId', 'birthDate'];

/** Every document kind, in the order the screen shows them and conflicts list them. */
export const documentKinds: readonly DocumentKind[] = [
  'nationalId',
  'nationalIdBack',
  'birthCertificate',
];

/** Fields each document can suggest. The ID card's back carries the national ID only (§2). */
export const readableFields: Record<DocumentKind, readonly IdentityField[]> = {
  nationalId: identityFields,
  nationalIdBack: ['nationalId'],
  birthCertificate: identityFields,
};

/** A hire references at most one scan of each document (§2: 0–3 scans). */
export const maxScansPerHire = documentKinds.length;

export function normalizeDigits(value: string): string {
  return value.replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15));
}

function normalizeForCompare(field: IdentityField, value: string): string {
  const trimmed = value.trim();
  if (field === 'nationalId') return normalizeDigits(trimmed).replace(/\s+/g, '');
  if (field === 'fullName') return trimmed.replace(/\s+/g, ' ');
  return trimmed;
}

/** The value a field takes when filled from a document or a conflict choice. */
export function fillValue(field: IdentityField, value: string): string {
  return field === 'nationalId' ? normalizeForCompare(field, value) : value.trim();
}

function extractField(scan: ScanFieldsSource | undefined, field: IdentityField): string | null {
  if (!scan) return null;
  const hit = scan.fields.find((item) => item.field === field);
  if (!hit || hit.value === null) return null;
  const trimmed = hit.value.trim();
  return trimmed ? trimmed : null;
}

/** How many of the fields a document can suggest were read on this scan. */
export function fieldsRead(kind: DocumentKind, scan: ScanFieldsSource): number {
  return readableFields[kind].filter((field) => extractField(scan, field) !== null).length;
}

/**
 * Fills the identity fields from up to three scans. Sources that agree fill the field (and mark it
 * matched when there are two or more); a lone source fills it; sources that disagree raise one
 * conflict listing every source. A field HR has edited is never overwritten.
 */
export function reconcileSuggestions(
  state: ReconcileState,
  scans: Partial<Record<DocumentKind, ScanFieldsSource | undefined>>,
): ReconcileOutput {
  const nextValues: HireDraft = { ...state.values };
  const conflicts: Partial<Record<IdentityField, FieldConflict>> = {};
  const matched: Partial<Record<IdentityField, boolean>> = {};

  for (const field of identityFields) {
    const values: ConflictSource[] = [];
    for (const kind of documentKinds) {
      if (!readableFields[kind].includes(field)) continue;
      const value = extractField(scans[kind], field);
      if (value) values.push({ kind, value });
    }
    if (!values.length) continue;

    const distinct = new Set(values.map(({ value }) => normalizeForCompare(field, value)));
    if (distinct.size > 1) {
      const seen = new Set(state.resolved[field] ?? []);
      conflicts[field] = {
        field,
        values,
        resolved: field in state.resolved && [...distinct].every((value) => seen.has(value)),
      };
      continue;
    }
    if (values.length > 1) matched[field] = true;
    if (!state.touched[field]) nextValues[field] = fillValue(field, values[0].value);
  }

  return { values: nextValues, conflicts, matched };
}

/** One button on the conflict card: the source, its value, and whether HR picked that value. */
export interface ConflictChoice extends ConflictSource {
  selected: boolean;
}

export function conflictChoices(conflict: FieldConflict, current: string): ConflictChoice[] {
  const chosen = normalizeForCompare(conflict.field, current);
  return conflict.values.map((source) => ({
    ...source,
    selected: conflict.resolved && normalizeForCompare(conflict.field, source.value) === chosen,
  }));
}

/** Documents taking part in a conflict HR has not resolved yet. */
export function documentsInConflict(
  conflicts: Partial<Record<IdentityField, FieldConflict>>,
): DocumentKind[] {
  const kinds = new Set<DocumentKind>();
  for (const conflict of Object.values(conflicts)) {
    if (conflict && !conflict.resolved) conflict.values.forEach(({ kind }) => kinds.add(kind));
  }
  return documentKinds.filter((kind) => kinds.has(kind));
}

type EditState = Pick<ReconcileState, 'values' | 'touched' | 'resolved'>;

/** The normalised values HR has seen once they act on a field: its sources plus their own value. */
function seenValues(
  field: IdentityField,
  sources: readonly string[],
  value: string,
): readonly string[] {
  return [...new Set([...sources, value].map((item) => normalizeForCompare(field, item)))];
}

/**
 * HR picks one source's value: the field takes it and the conflict counts as resolved until a
 * later scan brings a value HR has not seen.
 */
export function chooseConflictValue(
  state: Pick<ReconcileState, 'values' | 'resolved'>,
  conflict: FieldConflict,
  value: string,
): Pick<ReconcileState, 'values' | 'resolved'> {
  const { field } = conflict;
  const sources = conflict.values.map((source) => source.value);
  return {
    values: { ...state.values, [field]: fillValue(field, value) },
    resolved: { ...state.resolved, [field]: seenValues(field, sources, value) },
  };
}

/**
 * HR types into a field: the value is kept as typed and the field is never refilled by a later
 * scan. For an identity field, `conflict` is the field's current conflict, if any: typing resolves
 * it until a later scan brings a value HR has not seen.
 */
export function editField(
  state: EditState,
  field: keyof HireDraft,
  raw: string,
  conflict?: FieldConflict,
): EditState {
  const identity = (identityFields as readonly string[]).includes(field);
  const sources = conflict?.values.map((source) => source.value) ?? [];
  return {
    values: { ...state.values, [field]: raw },
    touched: { ...state.touched, [field]: true },
    resolved: identity
      ? { ...state.resolved, [field]: seenValues(field as IdentityField, sources, raw) }
      : state.resolved,
  };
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
  const jobTitle = draft.jobTitle.trim();

  if (!fullName || fullName.length > 150) issues.push('fullName');
  if (!/^[0-9]{14}$/.test(nationalId)) issues.push('nationalId');
  if (!isValidIsoDate(draft.birthDate.trim())) issues.push('birthDate');
  if (!draft.departmentId) issues.push('departmentId');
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
    draft.departmentId,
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
