import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNumber,
  IsObject,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { TAX_BRACKETS_MAX, type TaxBracket, type TaxRules } from '@cottonil/shared';

class BracketDto implements TaxBracket {
  @ValidateIf((_, v) => v !== null) @IsInt() width: number | null;
  @IsNumber() percent: number;
}

class InsuranceDto {
  @IsNumber() employeePercent: number;
  @IsNumber() employerPercent: number;
  @IsInt() minWage: number;
  @IsInt() maxWage: number;
}

/** `PUT /accounting/tax-rules`: the whole rule set; ranges are checked by `taxRulesIssues`. */
export class TaxRulesDto implements TaxRules {
  @IsArray()
  @ArrayMaxSize(TAX_BRACKETS_MAX)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => BracketDto)
  brackets: BracketDto[];
  @IsInt() personalExemption: number;
  @IsNumber() martyrPercent: number;
  @IsObject() @ValidateNested() @Type(() => InsuranceDto) insurance: InsuranceDto;
}
