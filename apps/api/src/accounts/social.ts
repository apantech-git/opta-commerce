import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import type { SocialProvider } from './account.schemas.js';

/** Quem o Google ou o Facebook dizem que a pessoa é. */
export type SocialProfile = { id: string; email: string | null; emailVerified: boolean; name: string };

export class SocialLoginError extends Error {
  override name = 'SocialLoginError';
}

/** Login com Google e Facebook (OAuth 2.0, fluxo de código). Os testes trocam por um falso. */
export abstract class SocialLogin {
  /** Provedores com chave configurada (sem chave, o botão não aparece na loja). */
  abstract enabled(): SocialProvider[];
  /** Página do provedor onde a pessoa escolhe a conta e autoriza. */
  abstract authorizeUrl(provider: SocialProvider, state: string, redirectUri: string): string;
  /** Troca o código da volta pelo perfil (servidor a servidor: o segredo nunca vai ao navegador). */
  abstract profile(provider: SocialProvider, code: string, redirectUri: string): Promise<SocialProfile>;
}

const FB = 'https://graph.facebook.com/v23.0';
const TIMEOUT_MS = 10_000;

@Injectable()
export class OAuthSocialLogin extends SocialLogin {
  constructor(private readonly config: ConfigService<Env, true>) {
    super();
  }

  private keys(provider: SocialProvider) {
    return provider === 'google'
      ? { id: this.config.get('GOOGLE_CLIENT_ID', { infer: true }), secret: this.config.get('GOOGLE_CLIENT_SECRET', { infer: true }) }
      : { id: this.config.get('FACEBOOK_APP_ID', { infer: true }), secret: this.config.get('FACEBOOK_APP_SECRET', { infer: true }) };
  }

  enabled(): SocialProvider[] {
    return (['google', 'facebook'] as const).filter((p) => {
      const k = this.keys(p);
      return !!k.id && !!k.secret;
    });
  }

  authorizeUrl(provider: SocialProvider, state: string, redirectUri: string) {
    const { id } = this.keys(provider);
    if (provider === 'google') {
      const q = new URLSearchParams({
        client_id: id,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid email profile',
        state,
        prompt: 'select_account',
      });
      return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
    }
    const q = new URLSearchParams({ client_id: id, redirect_uri: redirectUri, response_type: 'code', scope: 'email,public_profile', state });
    return `https://www.facebook.com/v23.0/dialog/oauth?${q}`;
  }

  async profile(provider: SocialProvider, code: string, redirectUri: string): Promise<SocialProfile> {
    const { id, secret } = this.keys(provider);
    if (provider === 'google') {
      const token = await this.json<{ access_token?: string }>('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
      });
      if (!token.access_token) throw new SocialLoginError('Google não devolveu o token.');
      const me = await this.json<{ sub?: string; email?: string; email_verified?: boolean; name?: string }>(
        'https://openidconnect.googleapis.com/v1/userinfo',
        { headers: { authorization: `Bearer ${token.access_token}` } },
      );
      if (!me.sub) throw new SocialLoginError('Google não devolveu o perfil.');
      return { id: me.sub, email: me.email?.toLowerCase() ?? null, emailVerified: me.email_verified === true, name: me.name ?? '' };
    }

    const q = new URLSearchParams({ client_id: id, client_secret: secret, redirect_uri: redirectUri, code });
    const token = await this.json<{ access_token?: string }>(`${FB}/oauth/access_token?${q}`);
    if (!token.access_token) throw new SocialLoginError('Facebook não devolveu o token.');
    const me = await this.json<{ id?: string; email?: string; name?: string }>(
      `${FB}/me?${new URLSearchParams({ fields: 'id,name,email', access_token: token.access_token })}`,
    );
    if (!me.id) throw new SocialLoginError('Facebook não devolveu o perfil.');
    // O Facebook só entrega o e-mail principal, já confirmado pela pessoa.
    return { id: me.id, email: me.email?.toLowerCase() ?? null, emailVerified: !!me.email, name: me.name ?? '' };
  }

  private async json<T>(url: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      throw new SocialLoginError(`Sem resposta de ${new URL(url).host}: ${(err as Error).message}`);
    }
    if (!res.ok) throw new SocialLoginError(`${new URL(url).host} respondeu ${res.status}.`);
    return (await res.json()) as T;
  }
}
