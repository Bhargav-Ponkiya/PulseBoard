import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CookieOptions, Request, Response } from 'express';
import {
  AuthUser,
  CurrentUser,
  Public,
  RateLimit,
  VisitorRequest,
} from '@app/common';
import { AuthService } from './auth.service';
import {
  ChangePasswordDto,
  LoginDto,
  RegisterDto,
  UpdateProfileDto,
} from './dto/auth.dto';
import { AuthResult, SessionTokens } from './token.types';

export const REFRESH_COOKIE = 'pb_refresh';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  /** Creates an account. The refresh token is set as an httpOnly cookie. */
  @Public()
  @RateLimit({ name: 'auth:register', limit: 5, windowSeconds: 3600 })
  @Post('register')
  async register(
    @Body() dto: RegisterDto,
    @Req() req: VisitorRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResult> {
    return this.withCookie(
      res,
      await this.auth.register(dto, req.visitorCountry ?? null),
    );
  }

  /** Signs in with email and password. */
  @Public()
  @RateLimit({ name: 'auth:login', limit: 10, windowSeconds: 900 })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Req() req: VisitorRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResult> {
    return this.withCookie(
      res,
      await this.auth.login(dto, req.visitorCountry ?? null),
    );
  }

  /** Exchanges the refresh cookie for a new access token (and rotates the cookie). */
  @Public()
  @RateLimit({ name: 'auth:refresh', limit: 60, windowSeconds: 900 })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: VisitorRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResult> {
    const token = this.readCookie(req);
    try {
      return this.withCookie(
        res,
        await this.auth.refresh(token ?? '', req.visitorCountry ?? null),
      );
    } catch (error) {
      res.clearCookie(REFRESH_COOKIE, this.cookieOptions(0));
      throw error;
    }
  }

  /** Ends this device's session. */
  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.logout(this.readCookie(req));
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions(0));
  }

  /** Current user. */
  @Get('me')
  async me(@CurrentUser() user: AuthUser): Promise<AuthResult['user']> {
    return this.auth.me(user.id);
  }

  /** Updates the display name. */
  @Patch('me')
  async updateProfile(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateProfileDto,
  ): Promise<AuthResult['user']> {
    return this.auth.updateProfile(user.id, dto);
  }

  /** Changes the password and signs out every session. */
  @RateLimit({ name: 'auth:password', limit: 5, windowSeconds: 900 })
  @Post('me/password')
  @HttpCode(HttpStatus.NO_CONTENT)
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body() dto: ChangePasswordDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.changePassword(user.id, dto);
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions(0));
  }

  private readCookie(req: Request): string | undefined {
    const cookies = req.cookies as
      | Record<string, string | undefined>
      | undefined;
    return cookies?.[REFRESH_COOKIE];
  }

  private withCookie(res: Response, session: SessionTokens): AuthResult {
    if (session.refreshToken) {
      res.cookie(
        REFRESH_COOKIE,
        session.refreshToken,
        this.cookieOptions(session.refreshMaxAgeMs),
      );
    }
    return {
      accessToken: session.accessToken,
      accessTokenExpiresIn: session.accessTokenExpiresIn,
      user: session.user,
    };
  }

  /**
   * The browser reaches the API through the frontend's own domain (a rewrite),
   * so the cookie is first-party: SameSite=Lax works and third-party cookie
   * blocking does not log users out.
   */
  private cookieOptions(maxAgeMs: number): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.get<boolean>('COOKIE_SECURE') === true,
      sameSite: 'lax',
      path: '/',
      maxAge: maxAgeMs,
    };
  }
}
