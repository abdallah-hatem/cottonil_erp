import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule, SessionGuard } from './core/auth';
import { HrModule } from './modules/hr';
@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }]), AuthModule, HrModule],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: SessionGuard },
  ],
})
export class AppModule {}
