import { EmployeesService } from './modules/hr/employees/employees.service';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { DatabaseService } from './database/database.service';
import { AuthService, AuthController, SessionGuard } from './core/auth';
import { ScansController, ScansService } from './modules/hr/scans';
import { EmployeesController } from './modules/hr/employees/employees.controller';
import { EmployeesRepository } from './modules/hr/employees/employees.repository';
import { PayrollController } from './modules/hr/payroll/payroll.controller';
@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }])],
  controllers: [AuthController, EmployeesController, ScansController, PayrollController],
  providers: [
    DatabaseService,
    AuthService,
    EmployeesRepository,
    EmployeesService,
    ScansService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: SessionGuard },
  ],
})
export class AppModule {}
