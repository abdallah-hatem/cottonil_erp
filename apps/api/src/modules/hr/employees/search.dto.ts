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
  dayFields,
  directoryViews,
  employeeFields,
  employeesPageSize,
  maxRules,
  maxValues,
  searchQueryMax,
  type DirectoryView,
  type EmployeeRule,
  type EmployeeSearch,
  type EmployeeField,
  type FilterField,
  type FilterRule,
  type Condition,
} from '@cottonil/shared';
import { trim } from './employee.dto';

class RuleValuesDto {
  @IsString() @MaxLength(20) condition: Condition;
  @IsArray()
  @ArrayMaxSize(maxValues)
  @IsString({ each: true })
  @MaxLength(150, { each: true })
  values: string[];
}
class RuleDto extends RuleValuesDto implements EmployeeRule {
  @IsIn(employeeFields) field: EmployeeField;
}
/** Everything of a search but its filters: each list says which columns it takes. */
export class SearchPageDto {
  /** Name or code (§3); refused when null or too long, like the payroll lookup's. */
  @ValidateIf((_, v) => v !== undefined)
  @trim()
  @IsString()
  @MaxLength(searchQueryMax)
  q?: string;
  @IsIn(['all', 'any']) match: 'all' | 'any';
  @IsInt() @Min(1) @Max(1000000) page = 1;
  @IsInt() @Min(1) @Max(100) limit = employeesPageSize;
}

export class SearchDto extends SearchPageDto implements EmployeeSearch {
  @ValidateIf((_, v) => v !== undefined) @IsIn(directoryViews) view?: DirectoryView;
  @IsArray()
  @ArrayMaxSize(maxRules)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => RuleDto)
  rules: RuleDto[];
}

class AttendanceRuleDto extends RuleValuesDto implements FilterRule {
  @IsIn([...employeeFields, ...dayFields]) field: FilterField;
}
/** The directory's search, with the columns of a day of attendance too. */
export class AttendanceSearchDto extends SearchPageDto {
  @IsArray()
  @ArrayMaxSize(maxRules)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => AttendanceRuleDto)
  rules: AttendanceRuleDto[];
}
