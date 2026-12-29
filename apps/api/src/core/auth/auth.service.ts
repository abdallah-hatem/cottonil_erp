import { createHash, randomBytes } from 'node:crypto';
import { HttpException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { compare, hash } from 'bcryptjs';
import { grants, type CompanyRef, type Session } from '@cottonil/shared';
import { AuthRepository } from './auth.repository';
import { LoginDto } from './login.dto';
import { fitsBcrypt, hashPassword } from './password';
import type { ChangePasswordDto } from './session.dto';

export const ACCESS_MS = 15 * 60 * 1000;
export const REFRESH_MS = 7 * 24 * 60 * 60 * 1000;
const PURGE_MS = 60 * 60 * 1000;
/** A user as sign-in and session lookups read them, with their own company. */
interface SessionUser {
  id: string;
  displayName: string;
  permissions: string[];
  isSuperAdmin: boolean;
  mustChangePassword: boolean;
  tenant: CompanyRef;
}

/**
 * What a session is and may do. Only a super admin works in the company the session names; anyone
 * else is always in their own, so losing the flag brings them back at once (§5). `admin` comes from
 * the flag alone: a stored permission of that name gives nothing.
 */
function userSession(user: SessionUser, chosen: CompanyRef = user.tenant): Session {
  const company = user.isSuperAdmin ? chosen : user.tenant;
  return {
    tenantId: company.id,
    company,
    userId: user.id,
    displayName: user.displayName,
    permissions: user.isSuperAdmin
      ? [...grants, 'admin']
      : grants.filter((grant) => user.permissions.includes(grant)),
    mustChangePassword: user.mustChangePassword,
  };
}

function optionalDigest(token: unknown) {
  if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token)) {
    return undefined;
  }
  return createHash('sha256').update(token).digest('hex');
}

function digest(token: unknown) {
  const value = optionalDigest(token);
  if (!value) throw new HttpException('SESSION_REQUIRED', 401);
  return value;
}

function issue() {
  const access = randomBytes(32).toString('base64url');
  const refresh = randomBytes(32).toString('base64url');
  return {
    tokens: { access, refresh },
    row: {
      accessHash: digest(access),
      refreshHash: digest(refresh),
      accessExpiresAt: new Date(Date.now() + ACCESS_MS),
      refreshExpiresAt: new Date(Date.now() + REFRESH_MS),
    },
  };
}

@Injectable()
export class AuthService implements OnModuleInit, OnModuleDestroy {
  // Keep password verification work comparable for unknown and known accounts.
  private readonly dummyHash = hash(randomBytes(32).toString('hex'), 12);

  private timer?: NodeJS.Timeout;

  constructor(private readonly sessions: AuthRepository) {}

  onModuleInit() {
    // Housekeeping only: every session lookup checks expiry itself.
    this.timer = setInterval(() => {
      void this.sessions
        .purgeExpired()
        .catch(() => Logger.warn('Expired session cleanup failed', 'AuthService'));
    }, PURGE_MS).unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async login({ email, password }: LoginDto) {
    const user = await this.sessions.findUser(email);
    const valid = await compare(password, user?.passwordHash ?? (await this.dummyHash));
    if (!user?.isActive || !valid || !fitsBcrypt(password)) {
      throw new HttpException('INVALID_CREDENTIALS', 401);
    }
    const { tokens, row } = issue();
    const actor = { tenantId: user.tenant.id, userId: user.id };
    if (!(await this.sessions.create(actor, row, user.passwordHash))) {
      throw new HttpException('INVALID_CREDENTIALS', 401);
    }
    return { tokens, actor: userSession(user) };
  }

  async authenticate(token: unknown) {
    const session = await this.sessions.findSession(digest(token));
    if (!session) throw new HttpException('SESSION_REQUIRED', 401);
    return { sessionId: session.id, actor: userSession(session.user, session.tenant) };
  }

  async refresh(token: unknown) {
    const refreshHash = digest(token);
    const { tokens, row } = issue();
    const session = await this.sessions.rotate(refreshHash, row);
    if (!session) throw new HttpException('SESSION_REQUIRED', 401);
    return { tokens, actor: userSession(session.user, session.tenant) };
  }

  /** Moves a super admin's session to another company; the route admits nobody else. */
  async enterCompany(actor: Session, sessionId: string, companyId: string): Promise<Session> {
    if (companyId === actor.tenantId) return actor;
    const company = await this.sessions.enterCompany(actor.userId, sessionId, companyId);
    return { ...actor, tenantId: company.id, company };
  }

  /** The caller's own password. Every other session of theirs ends. */
  async changePassword(
    actor: Session,
    sessionId: string,
    { currentPassword, newPassword }: ChangePasswordDto,
  ): Promise<Session> {
    const { passwordHash: current, tenantId } = await this.sessions.own(actor.userId);
    // Not 401: the session is fine, and the web app would try to renew it.
    if (!fitsBcrypt(currentPassword) || !(await compare(currentPassword, current))) {
      throw new HttpException('CURRENT_PASSWORD_WRONG', 400);
    }
    if (newPassword === currentPassword) throw new HttpException('PASSWORD_SAME', 400);
    // In their own company's history, wherever a super admin is working.
    const changed = await this.sessions.changePassword(
      { tenantId, userId: actor.userId },
      sessionId,
      current,
      await hashPassword(newPassword),
    );
    if (!changed) throw new HttpException('CURRENT_PASSWORD_WRONG', 400);
    return { ...actor, mustChangePassword: false };
  }

  async logout(access: unknown, refresh: unknown) {
    const accessHash = optionalDigest(access);
    const refreshHash = optionalDigest(refresh);
    if (accessHash || refreshHash) await this.sessions.revoke(accessHash, refreshHash);
    return { signedOut: true };
  }
}
