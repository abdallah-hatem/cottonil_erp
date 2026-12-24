import { ExecutionContext, HttpException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  type ThrottlerLimitDetail,
  type ThrottlerModuleOptions,
  type ThrottlerRequest,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import type { Response } from 'express';
import { AuthService } from './auth.service';
import { ACCOUNT_LIMIT, accountLimitKey, normalizeEmail, rateLimits } from './rate-limit';
import { liveSession, routeAccess, type AuthRequest } from './session.guard';

/**
 * The request limits (`rate-limit.ts`) as a global guard. It runs before `SessionGuard`, so a
 * refused sign-in, session or permission counts too. Over a limit: 429 `RATE_LIMITED` with
 * `Retry-After` in seconds.
 */
@Injectable()
export class RateLimitGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storage: ThrottlerStorage,
    reflector: Reflector,
    private readonly auth: AuthService,
  ) {
    super(options, storage, reflector);
  }

  protected override async handleRequest(props: ThrottlerRequest): Promise<boolean> {
    const { context, throttler } = props;
    const request = context.switchToHttp().getRequest<AuthRequest>();
    if (throttler.name === ACCOUNT_LIMIT) {
      const email = this.accountOf(context, request);
      return email === null || super.handleRequest({ ...props, getTracker: () => email });
    }
    const userId = await this.userId(context, request);
    const limit = userId ? rateLimits.user : rateLimits.address;
    const tracker = userId ? 'user:' + userId : 'address:' + (await this.getTracker(request));
    return super.handleRequest({ ...props, limit, getTracker: () => tracker });
  }

  /** The account a sign-in is about; null on other routes and when no email was sent (a 400). */
  private accountOf(context: ExecutionContext, request: AuthRequest): string | null {
    const limited = this.reflector.get<boolean | undefined>(accountLimitKey, context.getHandler());
    const email = (request.body as { email?: unknown } | undefined)?.email;
    return limited && typeof email === 'string' ? normalizeEmail(email) : null;
  }

  /** Who is signed in, or null for a public route and for a caller with no live session. */
  private async userId(context: ExecutionContext, request: AuthRequest): Promise<string | null> {
    if (routeAccess(this.reflector, context) === 'public') return null;
    try {
      return (await liveSession(this.auth, request)).actor.userId;
    } catch (err) {
      if (err instanceof HttpException) return null;
      throw err;
    }
  }

  protected override async throwThrottlingException(
    context: ExecutionContext,
    { timeToBlockExpire }: ThrottlerLimitDetail,
  ): Promise<void> {
    context
      .switchToHttp()
      .getResponse<Response>()
      .setHeader('Retry-After', Math.max(1, timeToBlockExpire));
    throw new HttpException('RATE_LIMITED', 429);
  }
}
