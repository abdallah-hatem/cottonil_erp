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
} from 'class-validator';
import {
  employeeFields,
  maxRules,
  maxValues,
  type EmployeeRule,
  type EmployeeSearch,
  type EmployeeField,
  type Condition,
} from '@cottonil/shared';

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
  @IsIn(['all', 'any']) match: 'all' | 'any';
  @IsArray()
  @ArrayMaxSize(maxRules)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => RuleDto)
  rules: RuleDto[];
  @IsInt() @Min(1) @Max(1000000) page = 1;
  @IsInt() @Min(1) @Max(100) limit = 12;
}
