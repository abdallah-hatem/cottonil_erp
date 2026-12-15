import { Body, Controller, HttpCode, HttpException, Post } from '@nestjs/common';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
  IsObject,
} from 'class-validator';
import { Type } from 'class-transformer';
import type { PreviewInput } from '@cottonil/shared';
import { RequirePermission } from '../../../core/auth';
import { EmployeesService } from '../employees/employees.service';
import { preview } from './domain/preview';
class AdjustmentDto {
  @Matches(/\S/) @MaxLength(100) label: string;
  @IsInt() @Min(0) @Max(Number.MAX_SAFE_INTEGER) amount: number;
}
class PayrollDto implements PreviewInput {
  @IsUUID('4') employeeId: string;
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) month: string;
  @IsInt() @Min(0) @Max(Number.MAX_SAFE_INTEGER) base: number;
  @IsArray()
  @ArrayMaxSize(100)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => AdjustmentDto)
  additions: AdjustmentDto[];
  @IsArray()
  @ArrayMaxSize(100)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => AdjustmentDto)
  deductions: AdjustmentDto[];
}
@Controller('hr/payroll')
@RequirePermission('payroll')
export class PayrollController {
  constructor(private employees: EmployeesService) {}
  @Post('preview') @HttpCode(200) async calculate(@Body() input: PayrollDto) {
    const result = preview(input);
    if (!result) throw new HttpException('INVALID_INPUT', 400);
    await this.employees.requireEmployee(input.employeeId);
    return result;
  }
}
