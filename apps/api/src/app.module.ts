import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule, RateLimitGuard, SessionGuard, rateLimitCounters } from './core/auth';
import { HrModule } from './modules/hr';
@Module({
  imports: [ThrottlerModule.forRoot(rateLimitCounters), AuthModule, HrModule],
  providers: [
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: SessionGuard },
  ],
})
export class AppModule {}
