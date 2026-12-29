import { Body, Controller, Get, HttpCode, HttpException, Post, Query } from '@nestjs/common';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateNested,
  IsObject,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  payBaseMax,
  payLineAmountMax,
  payLinesMax,
  type Adjustment,
  type PreviewInput,
} from '@cottonil/shared';
import type { Session } from '@cottonil/shared';
import { Actor, RequirePermission } from '../../../core/auth';
import { ResponseUtil } from '../../../common/utils/response.util';
import { EmployeesService } from '../employees/employees.service';
import { monthBeforeStart, preview } from './domain/preview';
import { LookupQuery } from './lookup.dto';
import { PayItemTypesService } from '../lists/pay-item-types.service';
/** One line: a shown type of the line's kind (§4, checked by the service) and an amount. */
class AdjustmentDto implements Adjustment {
  @IsUUID() typeId: string;
  @IsInt() @Min(0) @Max(payLineAmountMax) amount: number;
}
class PayrollDto implements PreviewInput {
  @IsUUID('4') employeeId: string;
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) month: string;
  @IsInt() @Min(1) @Max(payBaseMax) base: number;
  @IsArray()
  @ArrayMaxSize(payLinesMax)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => AdjustmentDto)
  additions: AdjustmentDto[];
  @IsArray()
  @ArrayMaxSize(payLinesMax)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => AdjustmentDto)
  deductions: AdjustmentDto[];
}
@Controller('hr/payroll')
@RequirePermission('payroll')
export class PayrollController {
  constructor(
    private employees: EmployeesService,
    private types: PayItemTypesService,
  ) {}
  /** Employee picker for payroll: code, name and department only (§3). */
  @Get('employees') async lookup(@Actor() actor: Session, @Query() query: LookupQuery) {
    return ResponseUtil.paginated(await this.employees.lookup(actor.tenantId, query));
  }
  @Post('preview') @HttpCode(200) async calculate(
    @Actor() actor: Session,
    @Body() input: PayrollDto,
  ) {
    // Each line's type must exist, be shown and match its kind (§4) — 400 with its own code.
    const result = preview({ ...input, ...(await this.types.lines(actor.tenantId, input)) });
    if (!result) throw new HttpException('INVALID_INPUT', 400);
    const { startDate } = await this.employees.requireEmployee(actor.tenantId, input.employeeId);
    // Refused without saying when they started: the lookup never tells payroll that (§3).
    if (monthBeforeStart(input.month, startDate))
      throw new HttpException('MONTH_BEFORE_START', 400);
    return result;
  }
}
