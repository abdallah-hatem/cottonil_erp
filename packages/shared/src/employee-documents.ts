/*
 * The papers HR keeps for an employee. The first six are needed (the military certificate from men
 * only), the last two are optional. None ever stops a hire: what is absent is listed as missing.
 */

/** In the order the screens show them. */
export const fileKinds = [
  'idCardFront',
  'idCardBack',
  'birthCertificate',
  'militaryCertificate',
  'workPermit',
  'insurancePrint',
  'proofOfResidence',
  'healthCertificate',
] as const;
export type FileKind = (typeof fileKinds)[number];

const optionalKinds: readonly FileKind[] = ['proofOfResidence', 'healthCertificate'];

/** The ID card (its date is printed on the back) and the military certificate; no other expires. */
export const expiringKinds = ['idCardBack', 'militaryCertificate'] as const;
export type ExpiringKind = (typeof expiringKinds)[number];
export const canExpire = (kind: FileKind): kind is ExpiringKind =>
  expiringKinds.some((k) => k === kind);

/** The 13th digit of a national ID is odd for a man. */
export const isMaleId = (nationalId: string) => /^\d{12}[13579]\d$/.test(nationalId);

export const neededKinds = (male: boolean): FileKind[] =>
  fileKinds.filter((k) => !optionalKinds.includes(k) && (male || k !== 'militaryCertificate'));

/** The needed papers that are not among `kept`. */
export const missingKinds = (male: boolean, kept: readonly FileKind[]) =>
  neededKinds(male).filter((kind) => !kept.includes(kind));

export const fileTypes = ['image/jpeg', 'image/png', 'application/pdf'] as const;
export type FileType = (typeof fileTypes)[number];
/** The largest file HR may keep: 8 MiB. */
export const maxFileBytes = 8 * 1024 * 1024;
/** The furthest ahead HR may ask to be told of an expiry: ten years. */
export const expiringDaysMax = 3650;

export interface EmployeeFile {
  id: string;
  kind: FileKind;
  type: FileType;
  size: number;
  uploadedBy: string;
  /** ISO time. */
  uploadedAt: string;
  /** False for an earlier version, kept after a newer file took its place. */
  current: boolean;
}
export interface EmployeeDocuments {
  /** The newest first. */
  files: EmployeeFile[];
  missing: FileKind[];
  /** The kinds this employee needs; the others are optional. */
  needed: FileKind[];
  expiry: Record<ExpiringKind, string | null>;
}
/** A document on a directory card whose date has passed or soon will. */
export interface ExpiringDocument {
  kind: ExpiringKind;
  expiryDate: string;
  /** Its last day is behind us (on the Cairo day). */
  expired: boolean;
}
export interface DocumentSettings {
  /** How many days ahead "Expiring soon" looks; null until HR sets it: only what has expired. */
  expiringDays: number | null;
}
