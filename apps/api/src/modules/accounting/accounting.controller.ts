import { Body, Controller, Get, Put } from '@nestjs/common';
import type { Session } from '@cottonil/shared';
import { Actor, RequirePermission } from '../../core/auth';
import { TaxRulesDto } from './tax/tax-rules.dto';
import { TaxRulesService } from './tax/tax-rules.service';

/** `/accounting`: the tax and insurance rules payroll applies. */
@RequirePermission('accounting')
@Controller('accounting')
export class AccountingController {
  constructor(private readonly tax: TaxRulesService) {}

  @Get('tax-rules') taxRules(@Actor() actor: Session) {
    return this.tax.get(actor.tenantId);
  }

  @Put('tax-rules') saveTaxRules(@Actor() actor: Session, @Body() input: TaxRulesDto) {
    return this.tax.save(actor, input);
  }
}
