/** Integer piastres (EGP × 100). `1400000` = EGP 14,000.00. */
export type Piastres = number;
/** `YYYY-MM-DD`. */
export type IsoDate = string;
/** ISO 8601 timestamp. */
export type IsoDateTime = string;
/** `YYYY-MM`. */
export type Month = string;
/** `HH:mm`, 24-hour. */
export type TimeOfDay = string;
/** Day count in steps of 0.25 (`1.25`). */
export type Days = number;
export type Uuid = string;

/** The envelope's pagination `meta`. */
export interface Meta {
  total: number;
  page: number;
  limit: number;
  hasNextPage?: boolean;
  hasPreviousPage?: boolean;
}

/** The house response envelope — every API response has this shape. */
export interface ApiResponse<T = unknown> {
  success: boolean;
  message: string;
  statusCode: number;
  data?: T;
  /** Stable machine code (see `ErrorCode`) on failures. */
  error?: string;
  /** Per-field validation messages (400 `VALIDATION_FAILED` only), untranslated, for debugging. */
  details?: string[];
  /** Values in the error's message (`ErrorParams`), e.g. `{ count }` minutes left on a sign-in lock. */
  params?: Record<string, string | number>;
  timestamp: string;
  path?: string;
  meta?: Meta;
}

/** A paginated list as returned by a repository, before the controller splits `meta` out. */
export interface Paginated<T> extends Required<Meta> {
  data: T[];
}

export type Permission = 'hr' | 'payroll';
export interface Session {
  userId: Uuid;
  displayName: string;
  permissions: Permission[];
}
export interface Suggestion {
  field: 'fullName' | 'nationalId' | 'birthDate';
  value: string | null;
  needsReview: boolean;
}
export interface ScanResult {
  scanId: Uuid;
  kind: 'nationalId' | 'nationalIdBack' | 'birthCertificate';
  expiresAt: IsoDateTime;
  fields: Suggestion[];
}
/**
 * One item of a managed lookup list (§4): departments now, pay addition / deduction types next.
 * Both names are required, ≤ `listNameMax` characters, unique per language after the §3 fold.
 * Never deleted — `isActive: false` hides it from new choices.
 */
export interface ListItem {
  id: Uuid;
  nameEn: string;
  nameAr: string;
  /** Position in the list (ascending), ties broken by English name. */
  sortOrder: number;
  isActive: boolean;
}
/** `POST` body of a managed list. Without `sortOrder` the item goes last. */
export interface ListItemInput {
  nameEn: string;
  nameAr: string;
  sortOrder?: number;
}
/** `PATCH` body of a managed list: rename, reorder, hide or show. */
export interface ListItemUpdate extends Partial<ListItemInput> {
  isActive?: boolean;
}
export const listNameMax = 100;
/** A list item as another record shows it (an employee's department). */
export type ListItemRef = Pick<ListItem, 'id' | 'nameEn' | 'nameAr'>;
export type Department = ListItem;
export type DepartmentRef = ListItemRef;

export interface EmployeeSummary {
  id: Uuid;
  fullName: string;
  department: DepartmentRef;
  jobTitle: string;
  startDate: IsoDate;
}
export interface Employee extends EmployeeSummary {
  code: string;
  nationalId: string;
  birthDate: IsoDate;
}
export interface Hire extends Omit<Employee, 'id' | 'code' | 'department'> {
  /** A shown department (§4); a hidden or unknown one is refused. */
  departmentId: Uuid;
  confirmed: true;
  scanIds: Uuid[];
}
/** One row of the payroll preview's employee picker (server-searched by name or code). */
export interface PayrollEmployeeOption {
  id: Uuid;
  code: string;
  fullName: string;
  department: DepartmentRef;
}
export interface Adjustment {
  label: string;
  amount: Piastres;
}
export interface PreviewInput {
  employeeId: Uuid;
  month: Month;
  base: Piastres;
  additions: Adjustment[];
  deductions: Adjustment[];
}
export interface Preview extends Omit<PreviewInput, 'additions' | 'deductions'> {
  currency: 'EGP';
  totalAdditions: Piastres;
  totalDeductions: Piastres;
  net: Piastres;
}

export * from './employee-search';
export * from './money';
export * from './new-hire';
export * from './search';
import type { StartState } from './employee-search';

export interface EmployeeCard extends EmployeeSummary {
  code: string;
  idSuffix: string;
  status: StartState;
}
export interface EmployeeProfile extends Employee {
  age: number;
  status: StartState;
  /** Display name of the operator who registered the record. */
  createdBy: string;
  /** When the record was registered (ISO time, from its creation audit); null when none exists. */
  createdAt: string | null;
}
