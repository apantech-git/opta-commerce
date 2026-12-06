import { CurrentUser, Public, RefreshTokenError } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import {
  Body,
  type CanActivate,
  Controller,
  Cookies,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Injectable,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import type { AuthUser } from '../common/auth-user.js';
import { apiError, notFound } from '../common/errors.js';
import type { Env } from '../config/env.js';
import {
  type ChangePasswordDto,
  changePasswordSchema,
  type LoginDto,
  loginSchema,
  type SignupDto,
  signupSchema,
  switchStoreSchema,
  updateMeSchema,
} from './auth.dto.js';
import { AuthService } from './auth.service.js';
import { REFRESH_COOKIE, RefreshCookie } from './refresh-cookie.js';

const sessionExpired = () =>
  apiError(HttpStatus.UNAUTHORIZED, 'SESSION_EXPIRED', 'Sua sessão expirou. Entre de novo.');

/** Lê as claims de um token que a própria API acabou de emitir (sem verificar de novo). */
function claimsOf(accessToken: string): Record<string, unknown> {
  try {
    return JSON.parse(Buffer.from(accessToken.split('.')[1] ?? '', 'base64url').toString('utf8'));
  } catch {
    return {};
  }
}

/**
 * Cadastro fechado (SIGNUP_ENABLED=false) responde 404 antes de validar o corpo:
 * guards rodam antes dos pipes, então a rota não revela quais campos espera.
 */
@Injectable()
export class SignupEnabledGuard implements CanActivate {
  constructor(private readonly config: ConfigService<Env, true>) {}

  canActivate() {
    if (!this.config.get('SIGNUP_ENABLED', { infer: true })) {
      throw notFound('O cadastro de novas lojas ainda não está aberto.');
    }
    return true;
  }
}

@Controller()
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookie: RefreshCookie,
  ) {}

  @Public()
  @UseGuards(SignupEnabledGuard)
  @Post('auth/signup')
  async signup(@Body({ schema: signupSchema }) dto: SignupDto, @Res({ passthrough: true }) res: unknown) {
    const { pair, remember, body } = await this.auth.signup(dto);
    this.cookie.set(res, pair.refreshToken, remember);
    return body;
  }

  @Public()
  @Post('auth/login')
  @HttpCode(200)
  async login(@Body({ schema: loginSchema }) dto: LoginDto, @Res({ passthrough: true }) res: unknown) {
    const { pair, remember, body } = await this.auth.login(dto);
    this.cookie.set(res, pair.refreshToken, remember);
    return body;
  }

  /** Novo token de acesso a partir do cookie de renovação (que também é girado). */
  @Public()
  @Post('auth/refresh')
  @HttpCode(200)
  async refresh(@Cookies(REFRESH_COOKIE) token: string | undefined, @Res({ passthrough: true }) res: unknown) {
    if (!token) throw sessionExpired();
    try {
      const pair = await this.auth.refresh(token);
      this.cookie.set(res, pair.refreshToken, claimsOf(pair.accessToken).remember !== false);
      return { accessToken: pair.accessToken, expiresIn: pair.expiresIn };
    } catch (err) {
      if (err instanceof RefreshTokenError) {
        this.cookie.clear(res);
        throw sessionExpired();
      }
      throw err;
    }
  }

  @Public()
  @Post('auth/logout')
  @HttpCode(204)
  async logout(@Cookies(REFRESH_COOKIE) token: string | undefined, @Res({ passthrough: true }) res: unknown) {
    await this.auth.logout(token);
    this.cookie.clear(res);
  }

  @Get('auth/me')
  @Can.Anyone()
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id, user.storeId);
  }

  @Post('auth/switch-store')
  @HttpCode(200)
  @Can.Anyone()
  async switchStore(
    @CurrentUser() user: AuthUser,
    @Body({ schema: switchStoreSchema }) dto: z.infer<typeof switchStoreSchema>,
    @Cookies(REFRESH_COOKIE) token: string | undefined,
    @Res({ passthrough: true }) res: unknown,
  ) {
    if (!token) throw sessionExpired();
    let pair;
    try {
      pair = await this.auth.switchStore(token, user, dto.storeId);
    } catch (err) {
      if (err instanceof RefreshTokenError) {
        this.cookie.clear(res);
        throw sessionExpired();
      }
      throw err;
    }
    this.cookie.set(res, pair.refreshToken, claimsOf(pair.accessToken).remember !== false);
    return this.auth.me(user.id, dto.storeId, pair);
  }

  @Patch('me')
  @Can.Anyone()
  async updateMe(@CurrentUser() user: AuthUser, @Body({ schema: updateMeSchema }) dto: z.infer<typeof updateMeSchema>) {
    await this.auth.updateName(user.id, dto.name);
    return this.auth.me(user.id, user.storeId);
  }

  /** Troca a senha, encerra as outras sessões e devolve um token novo para esta. */
  @Post('me/password')
  @HttpCode(200)
  @Can.Anyone()
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body({ schema: changePasswordSchema }) dto: ChangePasswordDto,
    @Headers('authorization') authorization: string | undefined,
    @Res({ passthrough: true }) res: unknown,
  ) {
    // Mantém a escolha "lembrar este aparelho" da sessão atual (claim do token já verificado).
    const remember = claimsOf((authorization ?? '').replace(/^Bearer\s+/i, '')).remember !== false;
    const pair = await this.auth.changePassword(user, dto, remember);
    this.cookie.set(res, pair.refreshToken, remember);
    return { accessToken: pair.accessToken, expiresIn: pair.expiresIn };
  }
}
