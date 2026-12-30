import { SearchDto } from './search.dto';
import { isUUID } from 'class-validator';
import {
  HttpCode,
  Param,
  ParseUUIDPipe,
  Body,
  Controller,
  Get,
  Headers,
  BadRequestException,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import type { Session } from '@cottonil/shared';
import { Actor, RequirePermission } from '../../../core/auth';
import { ResponseUtil } from '../../../common/utils/response.util';
import { EmployeeDto, EmployeeQuery } from './employee.dto';
import { EmployeesService } from './employees.service';
import { EmployeePayDto, EndDateDto } from './pay.dto';
import { LookupQuery } from '../payroll/lookup.dto';
@RequirePermission('hr')
@Controller('hr/employees')
export class EmployeesController {
  constructor(private employees: EmployeesService) {}
  @Post() create(
    @Actor() actor: Session,
    @Headers('idempotency-key') key: string,
    @Body() input: EmployeeDto,
  ) {
    if (!isUUID(key, '4')) throw new BadRequestException();
    return this.employees.create(actor, key, input);
  }
  @Get() async list(@Actor() actor: Session, @Query() query: EmployeeQuery) {
    return ResponseUtil.paginated(await this.employees.list(actor.tenantId, query));
  }

  /** HR's employee picker (penalties, incentives): code, name and department, by name or code. */
  @Get('options') async options(@Actor() actor: Session, @Query() query: LookupQuery) {
    return ResponseUtil.paginated(await this.employees.lookup(actor.tenantId, query));
  }

  @Post('search')
  @HttpCode(200)
  async search(@Actor() actor: Session, @Body() input: SearchDto) {
    return ResponseUtil.paginated(await this.employees.search(actor.tenantId, input));
  }
  /** Pay and social insurance (an insured employee must have an insurance number). */
  @Put(':id/pay') pay(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: EmployeePayDto,
  ) {
    return this.employees.changePay(actor, id, input);
  }
  /** The last working day: payroll and attendance leave them out from the next month. */
  @Put(':id/end-date') endDate(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: EndDateDto,
  ) {
    return this.employees.setEndDate(actor, id, input.endDate);
  }
  @Get(':id') profile(@Actor() actor: Session, @Param('id', ParseUUIDPipe) id: string) {
    return this.employees.profile(actor.tenantId, id);
  }
}
