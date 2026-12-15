import { createHash, randomBytes } from 'node:crypto';
import { HttpException, Injectable } from '@nestjs/common';
import { compare, hash } from 'bcryptjs';
import type { Session } from '@cottonil/shared';
import { DatabaseService } from '../../database/database.service';
import { audit } from '../audit';
import { LoginDto } from './login.dto';

export const ACCESS_MS = 15 * 60 * 1000;
export const REFRESH_MS = 7 * 24 * 60 * 60 * 1000;
const publicUser = { id: true, displayName: true, permissions: true } as const;

function userSession(user: { id: string; displayName: string; permissions: string[] }): Session {
  return {
    userId: user.id,
    displayName: user.displayName,
    permissions: user.permissions.filter(
      (key): key is 'hr' | 'payroll' => key === 'hr' || key === 'payroll',
    ),
  };
}

function digest(token: unknown) {
  if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token)) {
    throw new HttpException('SESSION_REQUIRED', 401);
  }
  return createHash('sha256').update(token).digest('hex');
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
export class AuthService {
  // Keep password verification work comparable for unknown and known accounts.
  private readonly dummyHash = hash(randomBytes(32).toString('hex'), 12);

  constructor(private readonly db: DatabaseService) {}

  async login({ email, password }: LoginDto) {
    const user = await this.db.user.findUnique({
      where: { email },
      select: { ...publicUser, passwordHash: true },
    });
    const valid = await compare(password, user?.passwordHash ?? (await this.dummyHash));
    if (!user || !valid || Buffer.byteLength(password) > 72) {
      throw new HttpException('INVALID_CREDENTIALS', 401);
    }
    const { tokens, row } = issue();
    await this.db.$transaction(async (tx) => {
      const session = await tx.session.create({ data: { ...row, userId: user.id } });
      await audit(tx, user.id, 'auth.session.created', session.id);
    });
    return { tokens, actor: userSession(user) };
  }

  async authenticate(token: unknown) {
    const session = await this.db.session.findUnique({
      where: { accessHash: digest(token), accessExpiresAt: { gt: new Date() } },
      select: { id: true, user: { select: publicUser } },
    });
    if (!session) throw new HttpException('SESSION_REQUIRED', 401);
    return { sessionId: session.id, actor: userSession(session.user) };
  }

  async refresh(token: unknown) {
    const refreshHash = digest(token);
    const { tokens, row } = issue();
    const actor = await this.db.$transaction(async (tx) => {
      // Match the old hash in the write so concurrent refreshes have just one winner.
      const result = await tx.session.updateMany({
        where: { refreshHash, refreshExpiresAt: { gt: new Date() } },
        data: row,
      });
      if (!result.count) throw new HttpException('SESSION_REQUIRED', 401);
      const session = await tx.session.findUniqueOrThrow({
        where: { accessHash: row.accessHash },
        select: { id: true, user: { select: publicUser } },
      });
      await audit(tx, session.user.id, 'auth.session.refreshed', session.id);
      return userSession(session.user);
    });
    return { tokens, actor };
  }

  async logout(userId: string, sessionId: string) {
    await this.db.$transaction(async (tx) => {
      const result = await tx.session.deleteMany({ where: { id: sessionId, userId } });
      if (result.count) await audit(tx, userId, 'auth.session.revoked', sessionId);
    });
    return { signedOut: true };
  }
}
