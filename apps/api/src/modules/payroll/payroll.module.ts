import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { HrModule } from '../hr';
import { AccountingModule } from '../accounting';
import { AccountingPayrollController, PayrollController } from './payroll.controller';
import { PayrollRepository } from './payroll.repository';
import { PayrollService } from './payroll.service';

@Module({
  imports: [DatabaseModule, HrModule, AccountingModule],
  controllers: [PayrollController, AccountingPayrollController],
  providers: [PayrollService, PayrollRepository],
})
export class PayrollModule {}
