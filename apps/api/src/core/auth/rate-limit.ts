import { SetMetadata } from '@nestjs/common';
import type { ThrottlerOptions } from '@nestjs/throttler';

/*
 * How often one caller may ask (§1). The whole factory can sit behind one address (an office
 * router, or the web server in front of this API), so nothing a person does in normal use is
 * counted by address at a low limit.
 *
 * - `account`: sign-in attempts on one account, by the email typed, whatever address they come
 *   from. A caller cannot buy new attempts by changing its address.
 * - `address`: sign-ins from one address. A ceiling against trying many accounts.
 * - `user`: a signed-in person, per route. A renewal, a sign-out or a session that ran out counts by
 *   its cookie instead; a request with no cookie is refused at once and is not counted.
 */
export const rateLimits = { account: 10, address: 200, user: 120 } as const;
const ttl = 60_000;

/** The counter for sign-in attempts on one account; the other two share the `default` one. */
export const ACCOUNT_LIMIT = 'account';
/** `RateLimitGuard` lowers or raises `default`'s limit for who is asking. */
export const rateLimitCounters: ThrottlerOptions[] = [
  { name: 'default', ttl, limit: rateLimits.user },
  { name: ACCOUNT_LIMIT, ttl, limit: rateLimits.account, setHeaders: false },
];

export const accountLimitKey = Symbol('account-limit');
/**
 * Counts the route's requests by the account they are about: the `email` in the body, and on a
 * signed-in route the caller, who gets the same few tries.
 */
export const LimitPerAccount = () => SetMetadata(accountLimitKey, true);

export const sessionLimitKey = Symbol('session-limit');
/** Marks a public route that is about a session the caller has: never counted by address. */
export const LimitPerSession = () => SetMetadata(sessionLimitKey, true);

/** The account an email names, as sign-in looks it up. */
export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/**
 * The `TRUST_PROXY` setting as Express's `trust proxy`. Unset, `false` or `0` trusts nobody: the
 * caller's address is the connection's own and `X-Forwarded-For` is ignored.
 *
 * `loopback` believes the last `X-Forwarded-For` entry a proxy on this machine passed on. Set it
 * only when a proxy that appends the caller's address (Caddy, nginx, Traefik) is in front of the
 * web server. Next's rewrite alone forwards the header exactly as the browser sent it and adds
 * nothing, so trusting it there would let a caller choose its own address.
 */
export function trustedProxy(value: string | undefined): 'loopback' | null {
  const setting = value?.trim().toLowerCase() ?? '';
  if (['', 'false', '0'].includes(setting)) return null;
  if (setting === 'loopback') return 'loopback';
  throw new Error('TRUST_PROXY must be unset or "loopback"');
}
