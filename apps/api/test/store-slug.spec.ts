import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, signup, startTestApp, type TestApp } from './helpers.js';

describe('endereço da loja', () => {
  let t: TestApp;
  let token: string;
  let other: string;
  let first: string;
  let otherSlug: string;

  const check = (slug: string, tk = token) => t.http().get('/v1/store/slug-check').query({ slug }).set(bearer(tk)).expect(200);
  const change = (slug: string, status = 200, tk = token) => t.http().patch('/v1/store/slug').set(bearer(tk)).send({ slug }).expect(status);
  const tls = (domain: string, status: number) => t.http().get('/v1/public/tls-check').query({ domain }).expect(status);
  const unique = (p: string) => `${p}-${Math.random().toString(36).slice(2, 7)}`;

  beforeAll(async () => {
    t = await startTestApp();
    const a = await signup(t, 'endereco');
    token = a.token;
    first = (await t.http().get('/v1/store').set(bearer(token)).expect(200)).body.slug;
    const b = await signup(t, 'vizinha');
    other = b.token;
    otherSlug = (await t.http().get('/v1/store').set(bearer(other)).expect(200)).body.slug;
  });
  afterAll(async () => {
    await t?.close();
  });

  it('confere o endereço digitado', async () => {
    expect((await check(first)).body).toMatchObject({ available: true, current: true });
    expect((await check(otherSlug)).body).toMatchObject({ available: false, current: false });
    expect((await check('admin')).body).toMatchObject({ available: false, reason: 'Esse endereço é reservado. Escolha outro.' });
    expect((await check('Com Espaço')).body.available).toBe(false);
    expect((await check(unique('livre'))).body).toMatchObject({ available: true, current: false });
  });

  it('troca, guarda o antigo e redireciona', async () => {
    const next = unique('nova');
    const res = await change(next);
    expect(res.body).toMatchObject({ slug: next, previousSlugs: [first] });

    // O antigo aponta para o novo; a loja pública responde no novo.
    expect((await t.http().get(`/v1/public/storefront/${first}/moved`).expect(200)).body).toEqual({ slug: next });
    await t.http().get(`/v1/public/storefront/${next}/shell`).expect(200);
    await t.http().get(`/v1/public/storefront/${next}/moved`).expect(404);

    // Certificado: endereço atual e antigo sim; inventado ou de outro domínio, não.
    await tls(`${next}.serv.optacommerce.com.br`, 200);
    await tls(`${first}.serv.optacommerce.com.br`, 200);
    await tls('nao-existe-essa.serv.optacommerce.com.br', 404);
    await tls(`${next}.outro-dominio.com`, 404);
    await tls(`a.${next}.serv.optacommerce.com.br`, 404);

    // Logo depois de trocar, só dá para voltar a um endereço antigo.
    const blocked = await change(unique('outra'), 429);
    expect(blocked.body.code).toBe('SLUG_COOLDOWN');
    const back = await change(first);
    expect(back.body).toMatchObject({ slug: first, previousSlugs: [next] });
  });

  it('endereço antigo, em uso ou reservado não vai para outra loja', async () => {
    const { body } = await t.http().get('/v1/store').set(bearer(token)).expect(200);
    const old = body.previousSlugs[0] as string;
    expect((await change(old, 409, other)).body.code).toBe('SLUG_TAKEN');
    await change(body.slug, 409, other);
    await change('admin', 422, other);
    await t
      .http()
      .post('/v1/auth/signup')
      .send({ name: 'Outra Dona', email: `${unique('x')}@exemplo.com`, password: 'senha-forte-123', store: { name: 'Outra', slug: old } })
      .expect(409);
  });
});
