import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AccountingController } from './accounting.controller';
import { TaxRulesRepository } from './tax/tax-rules.repository';
import { TaxRulesService } from './tax/tax-rules.service';

@Module({
  imports: [DatabaseModule],
  controllers: [AccountingController],
  providers: [TaxRulesService, TaxRulesRepository],
  exports: [TaxRulesService],
})
export class AccountingModule {}
