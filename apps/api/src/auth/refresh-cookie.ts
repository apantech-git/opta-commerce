import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost } from '@nestjs/core';
import type { Env } from '../config/env.js';

/**
 * O token de renovação fica num cookie httpOnly, que o JavaScript do
 * Dashboard não lê; o token de acesso (curto) fica só na memória do Dashboard.
 * `SameSite=Strict` e o `path` restrito a `/v1/auth` mantêm o cookie fora de
 * qualquer outra requisição.
 */
export const REFRESH_COOKIE = 'opta_rt';
const PATH = '/v1/auth';
const THIRTY_DAYS = 30 * 24 * 60 * 60;

@Injectable()
export class RefreshCookie {
  private readonly secure: boolean;

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    config: ConfigService<Env, true>,
  ) {
    this.secure = config.get('NODE_ENV', { infer: true }) === 'production';
  }

  set(res: unknown, token: string, remember: boolean) {
    this.adapterHost.httpAdapter.setCookie?.(res, REFRESH_COOKIE, token, {
      httpOnly: true,
      secure: this.secure,
      sameSite: 'strict',
      path: PATH,
      // Sem "lembrar": cookie de sessão, some ao fechar o navegador.
      ...(remember && { maxAge: THIRTY_DAYS }),
    });
  }

  clear(res: unknown) {
    this.adapterHost.httpAdapter.clearCookie?.(res, REFRESH_COOKIE, { path: PATH });
  }
}
