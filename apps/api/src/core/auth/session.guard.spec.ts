import 'reflect-metadata';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  SessionGuard,
  RequirePermission,
  Public,
  Authenticated,
  FromAnyCompany,
  type AuthRequest,
} from './session.guard';
import type { AuthService } from './auth.service';

@RequirePermission('hr')
class Example {
  hr() {}

  @RequirePermission('payroll')
  payroll() {}

  @Public()
  signin() {}

  @Authenticated()
  me() {}

  @RequirePermission('admin')
  admin() {}

  @RequirePermission('hr')
  @FromAnyCompany()
  move() {}
}

const actor = { tenantId: 'tenant', userId: 'demo', displayName: 'Demo', permissions: ['hr'] };

function fixture(
  handler: () => void,
  controller: object = Example,
  { headers = {}, session = {} }: { headers?: object; session?: object } = {},
) {
  const request = { cookies: { cottonil_access: 'cookie' }, headers } as unknown as AuthRequest;
  const context = {
    getHandler: () => handler,
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  const authenticate = jest
    .fn()
    .mockResolvedValue({ actor: { ...actor, ...session }, sessionId: 'session' });
  const guard = new SessionGuard(new Reflector(), { authenticate } as unknown as AuthService);
  return { activate: () => guard.canActivate(context), request, authenticate };
}

describe('SessionGuard', () => {
  it('admits an HR user and attaches the actor to the request', async () => {
    const test = fixture(Example.prototype.hr);
    await expect(test.activate()).resolves.toBe(true);
    expect(test.authenticate).toHaveBeenCalledWith('cookie');
    expect(test.request.actor).toEqual(actor);
    expect(test.request.sessionId).toBe('session');
  });

  it('uses a route-specific payroll permission over the HR controller default', async () => {
    await expect(fixture(Example.prototype.payroll).activate()).rejects.toMatchObject({
      status: 403,
    });
  });

  it('denies undeclared access even with a session', async () => {
    await expect(fixture(() => {}, class {}).activate()).rejects.toMatchObject({ status: 403 });
  });

  it('allows explicitly public routes without an access cookie', async () => {
    const test = fixture(Example.prototype.signin);
    await expect(test.activate()).resolves.toBe(true);
    expect(test.authenticate).not.toHaveBeenCalled();
  });

  it('refuses a super admin route without the super admin permission', async () => {
    const { hr, admin } = Example.prototype;
    await expect(fixture(admin).activate()).rejects.toMatchObject({ status: 403 });
    const session = { permissions: ['hr', 'payroll', 'admin'] };
    await expect(fixture(admin, Example, { session }).activate()).resolves.toBe(true);
    await expect(fixture(hr, Example, { session }).activate()).resolves.toBe(true);
  });

  it('refuses a request from a page that shows another company, and only that', async () => {
    const { hr, me } = Example.prototype;
    const from = (company: string) => ({ headers: { 'x-company': company } });
    await expect(fixture(hr, Example, from('other')).activate()).rejects.toMatchObject({
      status: 409,
      message: 'COMPANY_CHANGED',
    });
    await expect(fixture(hr, Example, from('')).activate()).rejects.toMatchObject({ status: 409 });
    await expect(fixture(hr, Example, from('tenant')).activate()).resolves.toBe(true);
    await expect(fixture(me, Example, from('other')).activate()).resolves.toBe(true);
    const { move } = Example.prototype;
    await expect(fixture(move, Example, from('other')).activate()).resolves.toBe(true);
    const session = { permissions: ['payroll'] };
    await expect(fixture(move, Example, { session }).activate()).rejects.toMatchObject({
      status: 403,
    });
  });

  it('allows only the session itself until a temporary password is changed', async () => {
    const { hr, me } = Example.prototype;
    const session = { mustChangePassword: true };
    await expect(fixture(hr, Example, { session }).activate()).rejects.toMatchObject({
      status: 403,
      message: 'PASSWORD_CHANGE_REQUIRED',
    });
    await expect(fixture(me, Example, { session }).activate()).resolves.toBe(true);
  });
});
