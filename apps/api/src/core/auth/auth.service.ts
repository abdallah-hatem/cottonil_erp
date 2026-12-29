import { createHash, randomBytes } from 'node:crypto';
import { HttpException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { compare, hash } from 'bcryptjs';
import type { Session } from '@cottonil/shared';
import { AuthRepository } from './auth.repository';
import { LoginDto } from './login.dto';

export const ACCESS_MS = 15 * 60 * 1000;
export const REFRESH_MS = 7 * 24 * 60 * 60 * 1000;
const PURGE_MS = 60 * 60 * 1000;
function userSession(user: {
  id: string;
  tenantId: string;
  displayName: string;
  permissions: string[];
}): Session {
  return {
    tenantId: user.tenantId,
    userId: user.id,
    displayName: user.displayName,
    permissions: user.permissions.filter(
      (key): key is 'hr' | 'payroll' => key === 'hr' || key === 'payroll',
    ),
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
    if (!user || !valid || Buffer.byteLength(password) > 72) {
      throw new HttpException('INVALID_CREDENTIALS', 401);
    }
    const { tokens, row } = issue();
    await this.sessions.create({ tenantId: user.tenantId, userId: user.id }, row);
    return { tokens, actor: userSession(user) };
  }

  async authenticate(token: unknown) {
    const session = await this.sessions.findSession(digest(token));
    if (!session) throw new HttpException('SESSION_REQUIRED', 401);
    return { sessionId: session.id, actor: userSession(session.user) };
  }

  async refresh(token: unknown) {
    const refreshHash = digest(token);
    const { tokens, row } = issue();
    const actor = await this.sessions.rotate(refreshHash, row);
    if (!actor) throw new HttpException('SESSION_REQUIRED', 401);
    return { tokens, actor: userSession(actor) };
  }

  async logout(access: unknown, refresh: unknown) {
    const accessHash = optionalDigest(access);
    const refreshHash = optionalDigest(refresh);
    if (accessHash || refreshHash) await this.sessions.revoke(accessHash, refreshHash);
    return { signedOut: true };
  }
}
