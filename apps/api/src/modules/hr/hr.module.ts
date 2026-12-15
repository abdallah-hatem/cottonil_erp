import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { EmployeesService } from './employees/employees.service';
import { EmployeesRepository } from './employees/employees.repository';
import { EmployeesController } from './employees/employees.controller';
import { PayrollController } from './payroll/payroll.controller';
import { ScansController, ScansService } from './scans';
import { ScansRepository } from './scans/scans.repository';
@Module({
  imports: [DatabaseModule],
  controllers: [EmployeesController, ScansController, PayrollController],
  providers: [EmployeesService, EmployeesRepository, ScansService, ScansRepository],
  exports: [EmployeesService],
})
export class HrModule {}
