import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsUUID, Matches, Max, Min, ValidateIf } from 'class-validator';
import {
  INSURANCE_NUMBER_RE,
  SALARY_MAX,
  insuranceStatuses,
  type EmployeePay,
  type InsuranceStatus,
} from '@cottonil/shared';

const nullable = ValidateIf((_, v) => v !== null);

/** `PUT /hr/employees/:id/end-date`: the last working day, or null when they stay. */
export class EndDateDto {
  @nullable
  @Matches(/^[1-9]\d{3}-\d\d-\d\d$/)
  @IsDateString({ strict: true })
  endDate: string | null;
}

/**
 * `PUT /hr/employees/:id/pay`: the whole pay and insurance record. Insured → insurance number,
 * insured wage and start date are required; not insured → all three must be null (400
 * `INSURANCE_NUMBER_REQUIRED` / `INSURANCE_FIELDS_NOT_ALLOWED`, checked by the service).
 */
export class EmployeePayDto implements EmployeePay {
  @nullable @IsInt() @Min(1) @Max(SALARY_MAX) basicSalary: number | null;
  @IsInt() @Min(0) @Max(SALARY_MAX) allowances: number;
  @IsIn(insuranceStatuses) insuranceStatus: InsuranceStatus;
  // Arabic-Indic digits read as Western, spaces dropped.
  @Transform(({ value }) =>
    typeof value === 'string'
      ? value.replace(/\s/g, '').replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15)) || null
      : value,
  )
  @nullable
  @Matches(INSURANCE_NUMBER_RE)
  insuranceNumber: string | null;
  @nullable @IsInt() @Min(1) @Max(SALARY_MAX) insuredWage: number | null;
  @nullable
  @Matches(/^\d{4}-\d\d-\d\d$/)
  @IsDateString({ strict: true })
  insuranceStartDate: string | null;
  /** A shown level (a hidden one stays only on employees who already have it). */
  @nullable @IsUUID() levelId: string | null = null;
  /** The employee's user number on the fingerprint machines (digits, leading zeros dropped). */
  @Transform(({ value }) =>
    typeof value === 'string'
      ? value
          .trim()
          .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15))
          .replace(/^0+(?=\d)/, '') || null
      : value,
  )
  @nullable
  @Matches(/^\d{1,9}$/)
  fingerprintId: string | null = null;
}
