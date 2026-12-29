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

/** What a user may be given in their company. */
export type Grant = 'hr' | 'payroll' | 'accounting';
export const grants: readonly Grant[] = ['hr', 'payroll', 'accounting'];
/** What a session may do. `admin` is a super admin (§5): it is never stored as a grant. */
export type Permission = Grant | 'admin';
/** A company as other records show it (§5). */
export type CompanyRef = Pick<ListItem, 'id' | 'nameEn' | 'nameAr'>;
export interface Session {
  /** The company being worked in: every record the session sees or writes is that tenant's. */
  tenantId: Uuid;
  /** The same company, with its names. */
  company: CompanyRef;
  userId: Uuid;
  displayName: string;
  /** A super admin has all of them, in whichever company they work in. */
  permissions: Permission[];
  /** Signed in with a temporary password: nothing but `auth/*` answers until it is changed. */
  mustChangePassword: boolean;
}
/** The company the page on screen belongs to. Not the session's any more: 409 `COMPANY_CHANGED`. */
export const companyHeader = 'X-Company';
/** Characters in a new password; at most `passwordMaxBytes` once encoded (bcrypt reads no more). */
export const passwordMin = 10;
export const passwordMaxBytes = 72;
export const displayNameMax = 100;
/** One company in the super admin's list (§5). */
export interface Company extends CompanyRef {
  /** Active users who belong to it. */
  users: number;
}
export interface CompanyInput {
  nameEn: string;
  nameAr: string;
}
/** One user in the super admin's list (§5). Never deleted: `isActive: false` ends their access. */
export interface UserAccount {
  id: Uuid;
  email: string;
  displayName: string;
  /** Fixed when the user is created. */
  company: CompanyRef;
  /** Their own grants; a super admin may do everything whatever these say. */
  permissions: Grant[];
  superAdmin: boolean;
  isActive: boolean;
  /** Has a temporary password they have not changed yet. */
  mustChangePassword: boolean;
}
/** `PATCH` body: any of these. */
export interface UserUpdate {
  displayName?: string;
  permissions?: Grant[];
  superAdmin?: boolean;
  isActive?: boolean;
}
export interface UserInput extends Required<Omit<UserUpdate, 'isActive'>> {
  companyId: Uuid;
  email: string;
  /** Temporary: they choose their own at the first sign-in. */
  password: string;
}
export interface Suggestion {
  field: IdentityField;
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
 * One item of a managed lookup list (§4): departments, and pay addition / deduction types.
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
  /** From the birth certificate; null when not recorded (§2). */
  motherName: string | null;
  /** The ID card's expiry date, from its back; null when not recorded (§2). */
  idExpiryDate: IsoDate | null;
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
/** Rows per adjustment list in the preview (§3). */
export const payLinesMax = 100;
/** The largest amount of one preview line, and of a pay item type's default (§3, §4). */
export const payLineAmountMax: Piastres = Number.MAX_SAFE_INTEGER;
/** The largest monthly base, EGP 1,000,000.00 (§3). The smallest is one piastre. */
export const payBaseMax: Piastres = 100_000_000;
/** Whether a pay item type adds to or deducts from pay (§4). Fixed when the type is created. */
export type PayItemKind = 'ADDITION' | 'DEDUCTION';
export const payItemKinds: readonly PayItemKind[] = ['ADDITION', 'DEDUCTION'];
/**
 * A pay addition or deduction type (§4) that payroll keeps: named in both languages (unique within
 * its kind), with an optional default amount the preview fills when the type is chosen.
 */
export interface PayItemType extends ListItem {
  kind: PayItemKind;
  /** Piastres, or `null` when choosing the type leaves the amount empty. */
  defaultAmount: Piastres | null;
}
/** `POST /hr/payroll/item-types`. */
export interface PayItemTypeInput extends ListItemInput {
  kind: PayItemKind;
  defaultAmount?: Piastres | null;
}
/** `PATCH /hr/payroll/item-types/:id`: never the kind; `defaultAmount: null` clears it. */
export interface PayItemTypeUpdate extends ListItemUpdate {
  defaultAmount?: Piastres | null;
}
/** One preview line: a shown type of the line's kind (§4) and an amount. */
export interface Adjustment {
  typeId: Uuid;
  amount: Piastres;
}
/** A preview line as the answer echoes it, with its type's names for display. */
export interface PreviewLine extends Adjustment, Pick<ListItemRef, 'nameEn' | 'nameAr'> {}
export interface PreviewInput {
  employeeId: Uuid;
  month: Month;
  base: Piastres;
  additions: Adjustment[];
  deductions: Adjustment[];
}
export interface Preview extends Omit<PreviewInput, 'additions' | 'deductions'> {
  currency: 'EGP';
  additions: PreviewLine[];
  deductions: PreviewLine[];
  totalAdditions: Piastres;
  totalDeductions: Piastres;
  net: Piastres;
}

export * from './cairo-day';
export * from './egyptian-id';
export * from './employee-search';
export * from './money';
export * from './new-hire';
export * from './payroll';
export * from './payroll-rules';
export * from './search';
import type { StartState } from './employee-search';
import type { IdentityField } from './new-hire';
import type { EmployeePay } from './payroll';

export interface EmployeeCard extends EmployeeSummary {
  code: string;
  idSuffix: string;
  status: StartState;
}
export interface EmployeeProfile extends Employee {
  /** Their last working day; null while they stay. Payroll leaves them out from the next month. */
  endDate: IsoDate | null;
  /** Pay and social insurance (HR only). */
  pay: EmployeePay;
  /** The level whose rules apply; null → the company's default rules. */
  level: ListItemRef | null;
  age: number;
  status: StartState;
  /** Display name of the operator who registered the record. */
  createdBy: string;
  /** When the record was registered (ISO time, from its creation audit); null when none exists. */
  createdAt: string | null;
}
