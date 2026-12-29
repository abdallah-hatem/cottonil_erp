import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { HttpException } from '@nestjs/common';
import type { Session } from '@cottonil/shared';
import { Actor, RequirePermission } from '../../core/auth';
import { AdjustmentDto, ReturnDto, YearQuery } from './payroll.dto';
import { PayrollService } from './payroll.service';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
function month(value: string) {
  if (!MONTH.test(value)) throw new HttpException('INVALID_INPUT', 400);
  return value;
}

/** `/payroll/runs`: calculate, adjust and approve the month's payroll. */
@RequirePermission('payroll')
@Controller('payroll/runs')
export class PayrollController {
  constructor(private readonly payroll: PayrollService) {}

  @Get() year(@Actor() actor: Session, @Query() query: YearQuery) {
    return this.payroll.year(actor.tenantId, query.year);
  }

  @Get(':month') get(@Actor() actor: Session, @Param('month') m: string) {
    return this.payroll.get(actor.tenantId, month(m));
  }

  /** One employee's payslip. */
  @Get(':month/lines/:employeeId') line(
    @Actor() actor: Session,
    @Param('month') m: string,
    @Param('employeeId', ParseUUIDPipe) employeeId: string,
  ) {
    return this.payroll.line(actor.tenantId, month(m), employeeId);
  }

  @Post(':month/calculate') @HttpCode(200) calculate(
    @Actor() actor: Session,
    @Param('month') m: string,
  ) {
    return this.payroll.calculate(actor, month(m));
  }

  @Post(':month/approve') @HttpCode(200) approve(
    @Actor() actor: Session,
    @Param('month') m: string,
  ) {
    return this.payroll.approve(actor, month(m));
  }

  @Post(':month/adjustments') addAdjustment(
    @Actor() actor: Session,
    @Param('month') m: string,
    @Body() input: AdjustmentDto,
  ) {
    return this.payroll.addAdjustment(actor, month(m), input);
  }

  @Delete(':month/adjustments/:id') removeAdjustment(
    @Actor() actor: Session,
    @Param('month') m: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.payroll.removeAdjustment(actor, month(m), id);
  }
}

/** `/accounting/payroll`: approved months — review, return to payroll, mark paid. */
@RequirePermission('accounting')
@Controller('accounting/payroll')
export class AccountingPayrollController {
  constructor(private readonly payroll: PayrollService) {}

  @Get() list(@Actor() actor: Session) {
    return this.payroll.approvedMonths(actor.tenantId);
  }

  @Get(':month') get(@Actor() actor: Session, @Param('month') m: string) {
    return this.payroll.accountingMonth(actor.tenantId, month(m));
  }

  @Post(':month/return') @HttpCode(200) returnToPayroll(
    @Actor() actor: Session,
    @Param('month') m: string,
    @Body() input: ReturnDto,
  ) {
    return this.payroll.returnToPayroll(actor, month(m), input.reason.trim());
  }

  @Post(':month/pay') @HttpCode(200) pay(@Actor() actor: Session, @Param('month') m: string) {
    return this.payroll.pay(actor, month(m));
  }
}
