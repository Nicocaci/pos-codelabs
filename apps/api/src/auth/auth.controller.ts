import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ChangeSucursalRequestSchema,
  LoginRequestSchema,
  PinRequestSchema,
  type AuthResponse,
  type ChangeSucursalRequest,
  type LoginRequest,
  type PinRequest,
  type PinUser,
  type SessionInfo,
} from '@codelabs-pos/shared';
import type { CookieOptions, Request, Response } from 'express';
import { ZodPipe } from '../common/zod.pipe';
import { ENV, type Env } from '../config/env';
import { AnySession, CurrentSession, Public } from './access';
import { AuthService } from './auth.service';
import {
  REFRESH_TTL_MS,
  SessionsService,
  toSessionInfo,
  type ActiveSession,
} from './sessions.service';

export const REFRESH_COOKIE = 'pos_refresh';

@Controller('auth')
export class AuthController {
  private readonly cookieOptions: CookieOptions;

  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionsService,
    @Inject(ENV) env: Env,
  ) {
    this.cookieOptions = {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    };
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(LoginRequestSchema)) body: LoginRequest,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse> {
    const { session, refreshToken } = await this.auth.login(body);
    const previous = this.readCookie(request);
    if (previous) await this.sessions.revokeByRefreshToken(previous);
    return this.respond(response, session, refreshToken);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse> {
    const token = this.readCookie(request);
    const result = token ? await this.sessions.refresh(token) : null;
    if (!result) {
      response.clearCookie(REFRESH_COOKIE, this.cookieOptions);
      throw new UnauthorizedException('Tu sesión venció. Volvé a entrar.');
    }
    return this.respond(response, result.session, result.refreshToken);
  }

  // Pública: se tiene que poder salir aunque el access token esté vencido.
  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const token = this.readCookie(request);
    if (token) await this.sessions.revokeByRefreshToken(token);
    response.clearCookie(REFRESH_COOKIE, this.cookieOptions);
  }

  @AnySession()
  @Get('me')
  me(@CurrentSession() session: ActiveSession): SessionInfo {
    return toSessionInfo(session);
  }

  @AnySession()
  @Get('pin')
  pinUsers(@CurrentSession() session: ActiveSession): Promise<PinUser[]> {
    return this.auth.listPinUsers(session);
  }

  @AnySession()
  @Post('pin')
  @HttpCode(200)
  async switchUser(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(PinRequestSchema)) body: PinRequest,
  ): Promise<SessionInfo> {
    return toSessionInfo(await this.auth.switchUser(session, body));
  }

  @AnySession()
  @Post('sucursal')
  @HttpCode(200)
  async changeSucursal(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(ChangeSucursalRequestSchema)) body: ChangeSucursalRequest,
  ): Promise<SessionInfo> {
    return toSessionInfo(await this.auth.changeSucursal(session, body.sucursalId));
  }

  private readCookie(request: Request): string | undefined {
    const cookies = request.cookies as Record<string, unknown>;
    const value = cookies[REFRESH_COOKIE];
    return typeof value === 'string' ? value : undefined;
  }

  private async respond(
    response: Response,
    session: ActiveSession,
    refreshToken?: string,
  ): Promise<AuthResponse> {
    if (refreshToken) {
      response.cookie(REFRESH_COOKIE, refreshToken, {
        ...this.cookieOptions,
        maxAge: REFRESH_TTL_MS,
      });
    }
    return {
      accessToken: await this.sessions.signAccessToken(session),
      session: toSessionInfo(session),
    };
  }
}
