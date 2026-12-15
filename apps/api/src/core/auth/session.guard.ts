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
    const access = this.reflector.getAllAndOverride<Access>(accessKey, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (access === 'public') return true;
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const { actor, sessionId } = await this.auth.authenticate(request.cookies?.cottonil_access);
    if (!access || (access !== 'authenticated' && !actor.permissions.includes(access))) {
      throw new HttpException('FORBIDDEN', 403);
    }
    request.actor = actor;
    request.sessionId = sessionId;
    return true;
  }
}
