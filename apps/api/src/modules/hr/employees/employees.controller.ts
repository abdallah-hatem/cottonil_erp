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
  Query,
} from '@nestjs/common';
import type { Session } from '@cottonil/shared';
import { Actor, RequirePermission } from '../../../core/auth';
import { ResponseUtil } from '../../../common/utils/response.util';
import { EmployeeDto, EmployeeQuery } from './employee.dto';
import { EmployeesService } from './employees.service';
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

  @Post('search')
  @HttpCode(200)
  async search(@Actor() actor: Session, @Body() input: SearchDto) {
    return ResponseUtil.paginated(await this.employees.search(actor.tenantId, input));
  }
  @Get(':id') profile(@Actor() actor: Session, @Param('id', ParseUUIDPipe) id: string) {
    return this.employees.profile(actor.tenantId, id);
  }
}
