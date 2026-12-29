import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AdminModule } from './core/admin';
import { AuthModule, RateLimitGuard, SessionGuard, rateLimitCounters } from './core/auth';
import { HrModule } from './modules/hr';
import { AccountingModule } from './modules/accounting';
import { PayrollModule } from './modules/payroll';
@Module({
  imports: [
    ThrottlerModule.forRoot(rateLimitCounters),
    AuthModule,
    AdminModule,
    HrModule,
    AccountingModule,
    PayrollModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: SessionGuard },
  ],
})
export class AppModule {}
