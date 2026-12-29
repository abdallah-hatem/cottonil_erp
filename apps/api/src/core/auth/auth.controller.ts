import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Session } from '@cottonil/shared';
import { AuthService, ACCESS_MS, REFRESH_MS } from './auth.service';
import {
  Actor,
  Authenticated,
  FromAnyCompany,
  Public,
  RequirePermission,
  SessionId,
} from './session.guard';
import { LoginDto } from './login.dto';
import { ChangePasswordDto, EnterCompanyDto } from './session.dto';
import { LimitPerAccount, LimitPerSession } from './rate-limit';

function sessionCookies(res: Response, tokens?: { access: string; refresh: string }) {
  const options = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
  };
  const access = { ...options, path: '/' };
  const refresh = { ...options, path: '/api/v1/auth' };
  if (tokens) {
    res.cookie('cottonil_access', tokens.access, { ...access, maxAge: ACCESS_MS });
    res.cookie('cottonil_refresh', tokens.refresh, { ...refresh, maxAge: REFRESH_MS });
  } else {
    res.clearCookie('cottonil_access', access);
    res.clearCookie('cottonil_access', { ...options, path: '/api/v1' });
    res.clearCookie('cottonil_refresh', refresh);
  }
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @LimitPerAccount()
  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const { actor, tokens } = await this.auth.login(dto);
    sessionCookies(res, tokens);
    return actor;
  }

  @Public()
  @LimitPerSession()
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { actor, tokens } = await this.auth.refresh(req.cookies?.cottonil_refresh);
    sessionCookies(res, tokens);
    return actor;
  }

  @Authenticated()
  @Get('me')
  me(@Actor() actor: Session) {
    return actor;
  }

  /** The company to work in from here on (§5). */
  @RequirePermission('admin')
  @FromAnyCompany()
  @Post('company')
  @HttpCode(200)
  enterCompany(
    @Actor() actor: Session,
    @SessionId() sessionId: string,
    @Body() { companyId }: EnterCompanyDto,
  ) {
    return this.auth.enterCompany(actor, sessionId, companyId);
  }

  @Authenticated()
  @LimitPerAccount()
  @Post('password')
  @HttpCode(200)
  changePassword(
    @Actor() actor: Session,
    @SessionId() sessionId: string,
    @Body() dto: ChangePasswordDto,
  ) {
    return this.auth.changePassword(actor, sessionId, dto);
  }

  // Access may have expired. The cookies themselves identify the session to end.
  @Public()
  @LimitPerSession()
  @Post('logout')
  @HttpCode(200)
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    sessionCookies(res);
    return this.auth.logout(req.cookies?.cottonil_access, req.cookies?.cottonil_refresh);
  }
}
