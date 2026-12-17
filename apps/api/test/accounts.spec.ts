import { getModelToken } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SocialProvider } from '../src/accounts/account.schemas.js';
import { SocialLogin, type SocialProfile } from '../src/accounts/social.js';
import { CUSTOMER_MODEL, type Customer } from '../src/orders/orders.schemas.js';
import { bearer, signup, startTestApp, type TestApp } from './helpers.js';

/** Google falso: o "código" da volta diz quem é a pessoa. */
class FakeSocial extends SocialLogin {
  people: Record<string, SocialProfile> = {
    ana: { id: 'g-ana', email: 'ana@exemplo.com', emailVerified: true, name: 'Ana Lima' },
    bia: { id: 'g-bia', email: 'bia@exemplo.com', emailVerified: true, name: 'Bia Reis' },
    semEmail: { id: 'g-x', email: null, emailVerified: false, name: 'X' },
  };
  enabled = (): SocialProvider[] => ['google'];
  authorizeUrl = (_p: SocialProvider, state: string, redirectUri: string) =>
    `https://idp.exemplo/auth?${new URLSearchParams({ state, redirect_uri: redirectUri })}`;
  profile = async (_p: SocialProvider, code: string) => {
    const p = this.people[code];
    if (!p) throw new Error('código inválido');
    return p;
  };
}

const ORIGIN = 'http://localhost:3000';

describe('conta do cliente na loja', () => {
  let t: TestApp;
  let owner: Awaited<ReturnType<typeof signup>>;
  let other: Awaited<ReturnType<typeof signup>>;
  let slug: string;
  let otherSlug: string;

  beforeAll(async () => {
    t = await startTestApp({}, [{ provide: SocialLogin, useValue: new FakeSocial() }]);
    owner = await signup(t, 'conta');
    other = await signup(t, 'outra');
    slug = (await t.http().get('/v1/store').set(bearer(owner.token)).expect(200)).body.slug;
    otherSlug = (await t.http().get('/v1/store').set(bearer(other.token)).expect(200)).body.slug;
  });
  afterAll(async () => {
    await t?.close();
  });

  const api = (path: string, s = slug) => `/v1/public/storefront/${s}/account${path}`;
  const me = (token: string, s = slug) => t.http().get(api('/me', s)).set('x-customer-session', token);
  const customers = (q = '') => t.http().get(`/v1/customers${q}`).set(bearer(owner.token)).expect(200);

  /** Ida ao Google e volta, como o navegador faria. Devolve o endereço da loja para onde a API mandou. */
  async function socialLogin(code: string, next = '/finalizar') {
    const start = await t
      .http()
      .get(`/v1/public/customer-auth/google/start?${new URLSearchParams({ store: slug, origin: ORIGIN, next })}`)
      .expect(302);
    const cookie = String(start.headers['set-cookie']).match(/opta_oauth=([^;]+)/)![1]!;
    const state = new URL(start.headers.location as string).searchParams.get('state')!;
    const back = await t
      .http()
      .get(`/v1/public/customer-auth/google/callback?${new URLSearchParams({ code, state })}`)
      .set('Cookie', `opta_oauth=${cookie}`)
      .expect(302);
    return new URL(back.headers.location as string);
  }

  it('mostra como entrar e os dados da loja para os termos', async () => {
    const res = await t.http().get(api('/info')).expect(200);
    expect(res.body).toMatchObject({
      providers: ['google'],
      socialStartUrl: 'http://localhost:3333/v1/public/customer-auth',
      termsVersion: expect.any(String),
      store: { name: expect.any(String) },
    });
  });

  it('cria a conta por e-mail só com o aceite dos termos', async () => {
    const body = { name: 'Carla Dias', email: 'Carla@Exemplo.com', password: 'senha-da-carla' };
    const refused = await t.http().post(api('/signup')).send(body).expect(422);
    expect(refused.body.fields).toHaveProperty('acceptTerms');

    const res = await t.http().post(api('/signup')).send({ ...body, acceptTerms: true, marketingOptIn: true }).expect(201);
    expect(res.body).toMatchObject({ token: expect.any(String), customer: { name: 'Carla Dias', email: 'carla@exemplo.com', providers: ['email'] } });
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');

    const dup = await t.http().post(api('/signup')).send({ ...body, acceptTerms: true }).expect(409);
    expect(dup.body.code).toBe('EMAIL_TAKEN');

    // O lojista vê a conta na tela de clientes.
    const list = await customers('?account=yes');
    expect(list.body.items).toEqual([
      expect.objectContaining({ email: 'carla@exemplo.com', ordersCount: 0, account: expect.objectContaining({ providers: ['email'], termsAcceptedAt: expect.any(String) }) }),
    ]);
    expect((await t.http().get('/v1/customers/summary').set(bearer(owner.token)).expect(200)).body.accounts).toBe(1);
  });

  it('entra com e-mail e senha, e sai', async () => {
    const wrong = await t.http().post(api('/login')).send({ email: 'carla@exemplo.com', password: 'errada-123' }).expect(401);
    expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
    const ok = await t.http().post(api('/login')).send({ email: 'CARLA@exemplo.com', password: 'senha-da-carla' }).expect(200);
    const token = ok.body.token as string;
    expect((await me(token).expect(200)).body).toMatchObject({ email: 'carla@exemplo.com', marketingOptIn: true });

    // A sessão de uma loja não vale em outra.
    expect((await me(token, otherSlug).expect(401)).body.code).toBe('LOGIN_REQUIRED');

    await t.http().post(api('/logout')).set('x-customer-session', token).expect(204);
    await me(token).expect(401);
  });

  it('quem comprou sem conta ganha a conta no mesmo cadastro', async () => {
    const model = t.app.get<Model<Customer>>(getModelToken(CUSTOMER_MODEL));
    const guest = await model.create({ storeId: owner.storeId, name: 'Davi Melo', email: 'davi@exemplo.com', ordersCount: 0 });
    const res = await t.http().post(api('/signup')).send({ name: 'Davi Melo', email: 'davi@exemplo.com', password: 'senha-do-davi', acceptTerms: true }).expect(201);
    expect(res.body.customer.id).toBe(String(guest._id));
    expect((await customers('?search=davi')).body.total).toBe(1);
    // Pedidos de antes da conta não aparecem nela.
    expect((await t.http().get(api('/orders')).set('x-customer-session', res.body.token).expect(200)).body.items).toEqual([]);
  });

  it('confere a volta do login social', async () => {
    const bad = await t
      .http()
      .get(`/v1/public/customer-auth/google/start?${new URLSearchParams({ store: slug, origin: 'https://golpe.exemplo', next: '/' })}`)
      .expect(400);
    expect(bad.body.code).toBe('BAD_ORIGIN');
    await t.http().get(`/v1/public/customer-auth/facebook/start?${new URLSearchParams({ store: slug, origin: ORIGIN })}`).expect(404);

    // Sem o cookie da ida (outra pessoa mandando o link), a volta não vale.
    const start = await t.http().get(`/v1/public/customer-auth/google/start?${new URLSearchParams({ store: slug, origin: ORIGIN })}`).expect(302);
    const state = new URL(start.headers.location as string).searchParams.get('state')!;
    await t.http().get(`/v1/public/customer-auth/google/callback?${new URLSearchParams({ code: 'ana', state })}`).expect(400);

    // Caminho de volta para fora da loja vira a página inicial.
    const back = await socialLogin('semEmail', '//golpe.exemplo');
    expect(back.origin).toBe(ORIGIN);
    expect(back.pathname).toBe('/entrar');
    expect(back.searchParams.get('erro')).toBe('sem-email');
    expect(back.searchParams.get('volta')).toBe('/');
  });

  it('cria a conta pelo Google depois do aceite e entra direto da segunda vez', async () => {
    const back = await socialLogin('ana');
    expect(back.pathname).toBe('/entrar/concluir');
    expect(back.searchParams.get('volta')).toBe('/finalizar');
    const ticket = back.searchParams.get('ticket')!;
    expect((await t.http().get(api(`/social/ticket?t=${ticket}`)).expect(200)).body).toEqual({ name: 'Ana Lima', email: 'ana@exemplo.com', provider: 'google' });

    await t.http().post(api('/social/complete')).send({ ticket }).expect(422);
    const done = await t.http().post(api('/social/complete')).send({ ticket, acceptTerms: true }).expect(201);
    expect(done.body.customer).toMatchObject({ email: 'ana@exemplo.com', providers: ['google'] });
    // A passagem é de uso único.
    await t.http().post(api('/social/complete')).send({ ticket, acceptTerms: true }).expect(404);

    const again = await socialLogin('ana');
    expect(again.pathname).toBe('/api/conta/retorno');
    const code = again.searchParams.get('codigo')!;
    const session = await t.http().post(api('/social/redeem')).send({ code }).expect(200);
    expect((await me(session.body.token).expect(200)).body.email).toBe('ana@exemplo.com');
    await t.http().post(api('/social/redeem')).send({ code }).expect(401);
  });

  it('liga o Google à conta por e-mail que já existe', async () => {
    await t.http().post(api('/signup')).send({ name: 'Bia Reis', email: 'bia@exemplo.com', password: 'senha-da-bia', acceptTerms: true }).expect(201);
    const back = await socialLogin('bia');
    expect(back.pathname).toBe('/api/conta/retorno');
    const session = await t.http().post(api('/social/redeem')).send({ code: back.searchParams.get('codigo') }).expect(200);
    expect(session.body.customer.providers).toEqual(['email', 'google']);
  });

  it('exclui a conta a pedido do cliente', async () => {
    const res = await t.http().post(api('/signup')).send({ name: 'Edu Prado', email: 'edu@exemplo.com', password: 'senha-do-edu', acceptTerms: true }).expect(201);
    await t.http().delete(api('/me')).set('x-customer-session', res.body.token).expect(204);
    await me(res.body.token).expect(401);
    await t.http().post(api('/login')).send({ email: 'edu@exemplo.com', password: 'senha-do-edu' }).expect(401);
    // Sem pedidos, o cadastro sai inteiro.
    expect((await customers('?search=edu')).body.total).toBe(0);
  });
});
