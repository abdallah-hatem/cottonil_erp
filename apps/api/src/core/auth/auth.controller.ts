import { Throttle } from '@nestjs/throttler';
import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Session } from '@cottonil/shared';
import { AuthService, ACCESS_MS, REFRESH_MS } from './auth.service';
import { Actor, Authenticated, Public } from './session.guard';
import { LoginDto } from './login.dto';

function sessionCookies(res: Response, tokens?: { access: string; refresh: string }) {
  const options = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
  };
  const access = { ...options, path: '/' };
  const refresh = { ...options, path: '/api/v1/auth' };
  if (tokens) {
    res.clearCookie('cottonil_access', { ...options, path: '/api/v1' });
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
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const { actor, tokens } = await this.auth.login(dto);
    sessionCookies(res, tokens);
    return actor;
  }

  @Public()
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

  // Access may have expired. The cookies themselves identify the session to end.
  @Public()
  @Post('logout')
  @HttpCode(200)
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    sessionCookies(res);
    return this.auth.logout(req.cookies?.cottonil_access, req.cookies?.cottonil_refresh);
  }
}
