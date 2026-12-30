import { Controller, Get, Query } from '@nestjs/common';
import type { Session } from '@cottonil/shared';
import { Actor, RequirePermission } from '../../../core/auth';
import { ResponseUtil } from '../../../common/utils/response.util';
import { EmployeesService } from '../employees/employees.service';
import { LookupQuery } from './lookup.dto';

@Controller('hr/payroll')
@RequirePermission('payroll')
export class PayrollController {
  constructor(private employees: EmployeesService) {}
  /** Employee picker for payroll: code, name and department only (§3). */
  @Get('employees') async lookup(@Actor() actor: Session, @Query() query: LookupQuery) {
    return ResponseUtil.paginated(await this.employees.lookup(actor.tenantId, query));
  }
}
