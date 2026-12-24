import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  HttpException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { Session } from '@cottonil/shared';
import { AuthService } from './auth.service';

type Permission = Session['permissions'][number];
type Access = 'public' | 'authenticated' | Permission;
const accessKey = Symbol('route-access');
export const Public = () => SetMetadata(accessKey, 'public');
export const Authenticated = () => SetMetadata(accessKey, 'authenticated');
export const RequirePermission = (key: Permission) => SetMetadata(accessKey, key);

export interface AuthRequest extends Request {
  actor: Session;
  sessionId: string;
  /** The lookup of the caller's session, kept so the guards ask the database once. */
  liveSession?: ReturnType<AuthService['authenticate']>;
}

/** The caller's session, or a rejection with 401 `SESSION_REQUIRED` when none is live. */
export function liveSession(auth: AuthService, request: AuthRequest) {
  return (request.liveSession ??= auth.authenticate(request.cookies?.cottonil_access));
}

/** Who may use a route, from its handler's declaration, else its controller's. */
export function routeAccess(reflector: Reflector, context: ExecutionContext) {
  return reflector.getAllAndOverride<Access | undefined>(accessKey, [
    context.getHandler(),
    context.getClass(),
  ]);
}

export const Actor = createParamDecorator(
  (_data: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<AuthRequest>().actor,
);

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const access = routeAccess(this.reflector, context);
    if (access === 'public') return true;
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const { actor, sessionId } = await liveSession(this.auth, request);
    if (!access || (access !== 'authenticated' && !actor.permissions.includes(access))) {
      throw new HttpException('FORBIDDEN', 403);
    }
    request.actor = actor;
    request.sessionId = sessionId;
    return true;
  }
}
