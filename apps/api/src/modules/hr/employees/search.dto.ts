import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsString,
  IsInt,
  Max,
  MaxLength,
  Min,
  ValidateNested,
  IsObject,
  ValidateIf,
} from 'class-validator';
import {
  employeeFields,
  employeesPageSize,
  maxRules,
  maxValues,
  searchQueryMax,
  type EmployeeRule,
  type EmployeeSearch,
  type EmployeeField,
  type Condition,
} from '@cottonil/shared';
import { trim } from './employee.dto';

class RuleDto implements EmployeeRule {
  @IsIn(employeeFields) field: EmployeeField;
  @IsString() @MaxLength(20) condition: Condition;
  @IsArray()
  @ArrayMaxSize(maxValues)
  @IsString({ each: true })
  @MaxLength(150, { each: true })
  values: string[];
}
export class SearchDto implements EmployeeSearch {
  /** Name or code (§3); refused when null or too long, like the payroll lookup's. */
  @ValidateIf((_, v) => v !== undefined)
  @trim()
  @IsString()
  @MaxLength(searchQueryMax)
  q?: string;
  @IsIn(['all', 'any']) match: 'all' | 'any';
  @IsArray()
  @ArrayMaxSize(maxRules)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => RuleDto)
  rules: RuleDto[];
  @IsInt() @Min(1) @Max(1000000) page = 1;
  @IsInt() @Min(1) @Max(100) limit = employeesPageSize;
}
