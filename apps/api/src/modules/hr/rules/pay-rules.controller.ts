import { Body, Controller, Get, Put } from '@nestjs/common';
import type { Session } from '@cottonil/shared';
import { Actor, RequirePermission } from '../../../core/auth';
import { PayRulesDto } from './pay-rules.dto';
import { PayRulesService } from './pay-rules.service';

/** `/hr/pay-rules`: the attendance, lateness and penalty rules payroll applies. */
@RequirePermission('hr')
@Controller('hr/pay-rules')
export class PayRulesController {
  constructor(private readonly rules: PayRulesService) {}

  @Get() read(@Actor() actor: Session) {
    return this.rules.get(actor.tenantId);
  }

  @Put() save(@Actor() actor: Session, @Body() input: PayRulesDto) {
    return this.rules.save(actor, input);
  }
}
