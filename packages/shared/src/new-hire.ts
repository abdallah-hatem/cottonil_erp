import { ageOn, cairoDay, yearsBefore } from './cairo-day';
import { decodeEgyptianIdBirthDate, isValidEgyptianId } from './egyptian-id';

/** What a scan can read. `motherName` from a birth certificate, `address` from the ID front,
 * `religion` and `idExpiryDate` from the ID back. */
export type ScanField =
  'fullName' | 'nationalId' | 'birthDate' | 'motherName' | 'address' | 'religion' | 'idExpiryDate';
/** As the ID card's back prints it, stored as a code. */
export type Religion = 'muslim' | 'christian' | 'jewish' | 'other';
export const religions: readonly Religion[] = ['muslim', 'christian', 'jewish', 'other'];
/** Fields a document can speak to. `birthDate` is not read from documents: it is calculated
 * from the national ID number, unless HR typed one. */
export type IdentityField = ScanField;
export type DocumentKind = 'nationalId' | 'nationalIdBack' | 'birthCertificate';

export interface ScanFieldsSource {
  fields: readonly { field: IdentityField; value: string | null }[];
}

export interface HireDraft {
  fullName: string;
  nationalId: string;
  birthDate: string;
  /** From the birth certificate; '' when unknown. */
  motherName: string;
  /** From the ID card's front; '' when unknown. */
  address: string;
  /** A `Religion` code from the ID card's back; '' when unknown. */
  religion: string;
  /** The ID card's expiry date, `YYYY-MM-DD`, from its back; '' when unknown. */
  idExpiryDate: string;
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
  /** Fields HR typed: theirs, so no scan overwrites or clears them (§2). A picked value is a scan's. */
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

export const emptyHireDraft: HireDraft = {
  fullName: '',
  nationalId: '',
  birthDate: '',
  motherName: '',
  address: '',
  religion: '',
  idExpiryDate: '',
  departmentId: '',
  jobTitle: '',
  startDate: '',
};

const identityFields: readonly IdentityField[] = [
  'fullName',
  'nationalId',
  'birthDate',
  'motherName',
  'address',
  'religion',
  'idExpiryDate',
];

/** The identity fields documents fill; the birth date follows the national ID instead. */
const scannedFields: readonly IdentityField[] = identityFields.filter((f) => f !== 'birthDate');

/** What each scanned document said, by document. */
export type HireScans = Partial<Record<DocumentKind, ScanFieldsSource | undefined>>;

/** Every document kind, in the order the screen shows them and conflicts list them. */
export const documentKinds: readonly DocumentKind[] = [
  'nationalId',
  'nationalIdBack',
  'birthCertificate',
];

/**
 * Fields each document can suggest: the front its name, number and address; the back its number,
 * religion and expiry date; the certificate the child's name and number and the mother's name.
 * None suggests the birth date: it is calculated from the national ID number.
 */
export const readableFields: Record<DocumentKind, readonly IdentityField[]> = {
  nationalId: ['fullName', 'nationalId', 'address'],
  nationalIdBack: ['nationalId', 'religion', 'idExpiryDate'],
  birthCertificate: ['fullName', 'nationalId', 'motherName'],
};

/** A hire references at most one scan of each document (§2: 0–3 scans). */
export const maxScansPerHire = documentKinds.length;

export function normalizeDigits(value: string): string {
  return value.replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15));
}

function normalizeForCompare(field: IdentityField, value: string): string {
  const trimmed = value.trim();
  if (field === 'nationalId') return normalizeDigits(trimmed).replace(/\s+/g, '');
  if (field === 'fullName' || field === 'motherName' || field === 'address')
    return trimmed.replace(/\s+/g, ' ');
  return trimmed;
}

/** The birth date a national ID encodes (Western or Arabic-Indic digits), or null. */
export function birthDateFromId(nationalId: string): string | null {
  return decodeEgyptianIdBirthDate(normalizeForCompare('nationalId', nationalId));
}

/** While HR has not typed a birth date, it follows the national ID (empty when none decodes). */
function deriveBirthDate<S extends ReconcileState>(state: S): S {
  if (state.touched.birthDate) return state;
  const birthDate = birthDateFromId(state.values.nationalId) ?? '';
  if (birthDate === state.values.birthDate) return state;
  return { ...state, values: { ...state.values, birthDate } };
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

/** The documents that read `field`, with what each said, in the order front, back, certificate. */
function sourcesOf(field: IdentityField, scans: HireScans): ConflictSource[] {
  const sources: ConflictSource[] = [];
  for (const kind of documentKinds) {
    if (!readableFields[kind].includes(field)) continue;
    const value = extractField(scans[kind], field);
    if (value) sources.push({ kind, value });
  }
  return sources;
}

/**
 * What the scans at hand leave in a field HR has not typed: its value (filled or picked) while one of them
 * still reads it, else the value they agree on, else nothing. A value whose scan was removed or
 * replaced is therefore never kept beside another person's (§2).
 */
function scannedValue(
  field: IdentityField,
  current: string,
  sources: readonly ConflictSource[],
): string {
  const held = normalizeForCompare(field, current);
  const readings = new Set(sources.map(({ value }) => normalizeForCompare(field, value)));
  if (readings.has(held)) return current;
  return readings.size === 1 ? fillValue(field, sources[0].value) : '';
}

/**
 * Reads the identity fields from up to three scans. Sources that agree fill the field (and mark it
 * matched when there are two or more); a lone source fills it; sources that disagree raise one
 * conflict listing every source; with no source left the field is emptied. A field HR has typed is
 * never changed.
 */
export function reconcileSuggestions(state: ReconcileState, scans: HireScans): ReconcileOutput {
  const nextValues: HireDraft = { ...state.values };
  const conflicts: Partial<Record<IdentityField, FieldConflict>> = {};
  const matched: Partial<Record<IdentityField, boolean>> = {};

  for (const field of scannedFields) {
    const values = sourcesOf(field, scans);
    if (!state.touched[field]) {
      nextValues[field] = scannedValue(field, state.values[field], values);
    }
    const distinct = new Set(values.map(({ value }) => normalizeForCompare(field, value)));
    if (distinct.size > 1) {
      const seen = new Set(state.resolved[field] ?? []);
      conflicts[field] = {
        field,
        values,
        resolved: field in state.resolved && [...distinct].every((value) => seen.has(value)),
      };
    } else if (values.length > 1) {
      matched[field] = true;
    }
  }

  if (!state.touched.birthDate) nextValues.birthDate = birthDateFromId(nextValues.nationalId) ?? '';

  return { values: nextValues, conflicts, matched };
}

/** The new-hire form's record: its values, which of them are HR's own, and what HR has confirmed. */
export interface HireForm extends ReconcileState {
  /** Identity fields whose scanned value HR has confirmed; cleared when a scan changes the value. */
  reviewed: Partial<Record<IdentityField, boolean>>;
  /** The "I verified" tick. */
  confirmed: boolean;
}

export const emptyHireForm: HireForm = {
  values: emptyHireDraft,
  touched: {},
  resolved: {},
  reviewed: {},
  confirmed: false,
};

/**
 * The form once the scans at hand change (one was read, replaced or removed). When that changes any
 * value, the confirmation is unticked: HR never submits a value they have not confirmed (§2).
 */
export function applyScans(form: HireForm, scans: HireScans): HireForm {
  const { values } = reconcileSuggestions(form, scans);
  const changed = identityFields.filter((field) => values[field] !== form.values[field]);
  if (!changed.length) return form;
  const reviewed = { ...form.reviewed };
  const resolved = { ...form.resolved };
  // HR's pick left with its scan, so a disagreement they once settled is open again.
  for (const field of changed) {
    delete reviewed[field];
    delete resolved[field];
  }
  return { ...form, values, reviewed, resolved, confirmed: false };
}

/** HR ticks or unticks "I verified": ticking confirms every value the scans had filled. */
export function confirmHire(form: HireForm, confirmed: boolean): HireForm {
  if (!confirmed) return { ...form, confirmed };
  return {
    ...form,
    confirmed,
    reviewed: Object.fromEntries(identityFields.map((field) => [field, true])),
  };
}

/**
 * The documents a field's value was read from, until HR edits the field, picks a source or ticks
 * the confirmation; empty for a value that is HR's own or already confirmed (§2).
 */
export function readFrom(form: HireForm, field: IdentityField, scans: HireScans): DocumentKind[] {
  if (form.touched[field] || form.reviewed[field] || !form.values[field]) return [];
  const value = normalizeForCompare(field, form.values[field]);
  return sourcesOf(field, scans)
    .filter((source) => normalizeForCompare(field, source.value) === value)
    .map(({ kind }) => kind);
}

/**
 * What the scans at hand agree on when it is not the value HR typed, and which documents read it.
 * HR's own value stays (§2), so the form has to say that the documents read something else. Null
 * while the scans disagree among themselves: the conflict card then lists every reading.
 */
export function readOtherwise(
  form: HireForm,
  field: IdentityField,
  scans: HireScans,
): { kinds: DocumentKind[]; value: string } | null {
  if (!form.touched[field]) return null;
  const sources = sourcesOf(field, scans);
  const readings = new Set(sources.map(({ value }) => normalizeForCompare(field, value)));
  if (readings.size !== 1 || readings.has(normalizeForCompare(field, form.values[field])))
    return null;
  return { kinds: sources.map(({ kind }) => kind), value: fillValue(field, sources[0].value) };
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

/** The normalised values HR has seen once they act on a field: its sources plus their own value. */
function seenValues(
  field: IdentityField,
  sources: readonly string[],
  value: string,
): readonly string[] {
  return [...new Set([...sources, value].map((item) => normalizeForCompare(field, item)))];
}

/**
 * HR picks one source's value: the conflict counts as resolved until a later scan brings a value HR
 * has not seen. The value still belongs to the scans: when none of them reads it any more it leaves
 * the field, so a picked name never outlives its card beside another person's ID (§2).
 */
export function chooseConflictValue<S extends ReconcileState & Partial<Pick<HireForm, 'reviewed'>>>(
  state: S,
  conflict: FieldConflict,
  value: string,
): S {
  const { field } = conflict;
  const sources = conflict.values.map((source) => source.value);
  return deriveBirthDate({
    ...state,
    values: { ...state.values, [field]: fillValue(field, value) },
    touched: { ...state.touched, [field]: false },
    reviewed: { ...state.reviewed, [field]: true },
    resolved: { ...state.resolved, [field]: seenValues(field, sources, value) },
  });
}

/**
 * HR types into a field: the value is kept as typed and the field is never refilled by a later
 * scan. For an identity field, `conflict` is the field's current conflict, if any: typing resolves
 * it until a later scan brings a value HR has not seen.
 */
export function editField<S extends ReconcileState>(
  state: S,
  field: keyof HireDraft,
  raw: string,
  conflict?: FieldConflict,
): S {
  const identity = (identityFields as readonly string[]).includes(field);
  const sources = conflict?.values.map((source) => source.value) ?? [];
  // Clearing the birth date hands it back to the national ID.
  const touched = field === 'birthDate' && !raw.trim() ? false : true;
  return deriveBirthDate({
    ...state,
    values: { ...state.values, [field]: raw },
    touched: { ...state.touched, [field]: touched },
    resolved: identity
      ? { ...state.resolved, [field]: seenValues(field as IdentityField, sources, raw) }
      : state.resolved,
  });
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** The youngest age, in full years on the start date, at which someone may be hired (§2). */
export const minHireAge = 15;
export const hireNameMax = 150;
export const hireJobTitleMax = 100;
export const hireMotherNameMax = 150;
export const hireAddressMax = 300;

/** The latest start date HR may enter: one year ahead of `today` (§2). */
export function latestStart(today: Date = cairoDay()): Date {
  return yearsBefore(today, -1);
}

/** What is wrong with a hire's dates (§2). The API answers 400 with the same code. */
export interface HireDateProblems {
  birthDate?: 'BIRTH_IN_FUTURE' | 'UNDER_MIN_AGE';
  startDate?: 'START_TOO_FAR';
}

/**
 * §2's date rules on real `YYYY-MM-DD` dates, judged on the Cairo day; one code per date. Without a
 * start date (null) the age is judged on the latest one HR may enter: too young then is too young
 * on any.
 */
export function hireDateProblems(
  birthDate: string | null,
  startDate: string | null,
  today: Date = cairoDay(),
): HireDateProblems {
  const latest = latestStart(today);
  const start = startDate ? new Date(startDate) : latest;
  const problems: HireDateProblems = {};
  if (birthDate) {
    const birth = new Date(birthDate);
    if (birth > today) problems.birthDate = 'BIRTH_IN_FUTURE';
    else if (ageOn(birth, start) < minHireAge) problems.birthDate = 'UNDER_MIN_AGE';
  }
  if (start > latest) problems.startDate = 'START_TOO_FAR';
  return problems;
}

/**
 * The birth date inside a valid national ID when it differs from the one entered, else null. Only a
 * warning: §2 lets HR confirm the hire anyway.
 */
export function otherBirthDateInId(nationalId: string, birthDate: string): string | null {
  const id = normalizeForCompare('nationalId', nationalId);
  if (!isValidEgyptianId(id) || !isValidIsoDate(birthDate.trim())) return null;
  const encoded = decodeEgyptianIdBirthDate(id);
  return encoded === birthDate.trim() ? null : encoded;
}

/** The form's parts in screen order: the first with a problem is where HR is taken. */
export const hireFields = [
  'fullName',
  'nationalId',
  'birthDate',
  'motherName',
  'address',
  'religion',
  'idExpiryDate',
  'departmentId',
  'jobTitle',
  'startDate',
  'confirmed',
] as const;
export type HireFormField = (typeof hireFields)[number];

export type HireProblem =
  | 'REQUIRED'
  | 'TOO_LONG'
  | 'NOT_14_DIGITS'
  | 'NOT_A_DATE'
  | 'CONFLICT'
  | 'NOT_CONFIRMED'
  | NonNullable<HireDateProblems[keyof HireDateProblems]>;
export type HireProblems = Partial<Record<HireFormField, HireProblem>>;

function textProblem(value: string, max: number): HireProblem | undefined {
  if (!value.trim()) return 'REQUIRED';
  return value.trim().length > max ? 'TOO_LONG' : undefined;
}

/** An optional field: nothing wrong while it is empty. */
function optionalText(value: string, max: number): HireProblem | undefined {
  return value.trim().length > max ? 'TOO_LONG' : undefined;
}

function dateProblem(value: string): HireProblem | undefined {
  if (!value.trim()) return 'REQUIRED';
  return isValidIsoDate(value.trim()) ? undefined : 'NOT_A_DATE';
}

/** Everything that stops the hire being saved, at most one problem for each part of the form. */
export function validateHireDraft(
  draft: HireDraft,
  conflicts: Partial<Record<IdentityField, FieldConflict>>,
  confirmed: boolean,
  today: Date = cairoDay(),
): { valid: boolean; problems: HireProblems } {
  const nationalId = normalizeDigits(draft.nationalId.trim());
  const found: HireProblems = {
    fullName: textProblem(draft.fullName, hireNameMax),
    nationalId: !nationalId
      ? 'REQUIRED'
      : /^[0-9]{14}$/.test(nationalId)
        ? undefined
        : 'NOT_14_DIGITS',
    birthDate: dateProblem(draft.birthDate),
    motherName: optionalText(draft.motherName, hireMotherNameMax),
    address: optionalText(draft.address, hireAddressMax),
    idExpiryDate: draft.idExpiryDate.trim() ? dateProblem(draft.idExpiryDate) : undefined,
    departmentId: draft.departmentId ? undefined : 'REQUIRED',
    jobTitle: textProblem(draft.jobTitle, hireJobTitleMax),
    startDate: dateProblem(draft.startDate),
    confirmed: confirmed ? undefined : 'NOT_CONFIRMED',
  };
  const dates = hireDateProblems(
    found.birthDate ? null : draft.birthDate.trim(),
    found.startDate ? null : draft.startDate.trim(),
    today,
  );
  found.birthDate ??= dates.birthDate;
  found.startDate ??= dates.startDate;
  // Settling the conflict fills the field, so it is the one thing to say about it.
  for (const field of identityFields) {
    if (conflicts[field] && !conflicts[field].resolved) found[field] = 'CONFLICT';
  }

  const problems: HireProblems = {};
  for (const field of hireFields) if (found[field]) problems[field] = found[field];
  return { valid: !Object.keys(problems).length, problems };
}

export function hirePayloadSignature(draft: HireDraft, scanIds: readonly string[]): string {
  return JSON.stringify([
    draft.fullName.trim(),
    normalizeDigits(draft.nationalId.trim()),
    draft.birthDate.trim(),
    draft.motherName.trim(),
    draft.address.trim(),
    draft.religion,
    draft.idExpiryDate.trim(),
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
