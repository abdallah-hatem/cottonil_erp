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
import {
  ACCOUNT_LIMIT,
  accountLimitKey,
  normalizeEmail,
  rateLimits,
  sessionLimitKey,
} from './rate-limit';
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
    if (!this.needsSession(context)) {
      const address = 'address:' + (await this.getTracker(request));
      return super.handleRequest({
        ...props,
        limit: rateLimits.address,
        getTracker: () => address,
      });
    }
    const caller = await this.callerOf(context, request);
    // A signed-in route that checks a password allows as few tries as sign-in does.
    const guessing = this.reflector.get<boolean | undefined>(accountLimitKey, context.getHandler());
    const limit = guessing ? rateLimits.account : rateLimits.user;
    return caller === null || super.handleRequest({ ...props, limit, getTracker: () => caller });
  }

  /** The account a sign-in is about; null on other routes and when no email was sent (a 400). */
  private accountOf(context: ExecutionContext, request: AuthRequest): string | null {
    const limited = this.reflector.get<boolean | undefined>(accountLimitKey, context.getHandler());
    const email = (request.body as { email?: unknown } | undefined)?.email;
    return limited && typeof email === 'string' ? normalizeEmail(email) : null;
  }

  /** Whether the route is about a session the caller already has: all but sign-in. */
  private needsSession(context: ExecutionContext): boolean {
    return (
      routeAccess(this.reflector, context) !== 'public' ||
      this.reflector.get<boolean | undefined>(sessionLimitKey, context.getHandler()) === true
    );
  }

  /**
   * Who a session's request counts against: the person, else the cookie it carries. Null without a
   * cookie. It is answered with no lookup, and counting it by address would let one caller keep
   * everyone at that address from renewing, signing out or reaching the sign-in form.
   */
  private async callerOf(context: ExecutionContext, request: AuthRequest): Promise<string | null> {
    const userId = await this.userId(context, request);
    if (userId) return 'user:' + userId;
    const cookies = (request.cookies ?? {}) as Record<string, unknown>;
    const token = cookies.cottonil_refresh ?? cookies.cottonil_access;
    // The storage key is a hash of this, so the token itself is never kept.
    return typeof token === 'string' && token ? 'session:' + token : null;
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
