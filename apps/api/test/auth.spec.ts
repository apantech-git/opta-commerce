import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, refreshCookieOf, signup, startTestApp, type TestApp } from './helpers.js';

describe('autenticação', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startTestApp();
  });
  afterAll(async () => {
    await t?.close();
  });

  it('cadastro cria usuário, loja e já entra', async () => {
    const owner = await signup(t);
    expect(owner.token).toBeTruthy();
    expect(owner.cookie).toMatch(/^opta_rt=/);
    const me = await t.http().get('/v1/auth/me').set(bearer(owner.token)).expect(200);
    expect(me.body.role).toBe('owner');
    expect(me.body.stores).toHaveLength(1);
  });

  it('rotas protegidas exigem token', async () => {
    await t.http().get('/v1/products').expect(401);
    await t.http().get('/v1/products').set(bearer('lixo')).expect(401);
  });

  it('login: senha errada e e-mail inexistente dão a mesma resposta', async () => {
    const owner = await signup(t);
    const wrong = await t.http().post('/v1/auth/login').send({ email: owner.email, password: 'errada-123' }).expect(401);
    const unknown = await t
      .http()
      .post('/v1/auth/login')
      .send({ email: 'ninguem@exemplo.com', password: 'errada-123' })
      .expect(401);
    expect(wrong.body).toEqual(unknown.body);
    expect(wrong.body.code).toBe('INVALID_CREDENTIALS');

    const ok = await t.http().post('/v1/auth/login').send({ email: owner.email, password: 'senha-forte-123' }).expect(200);
    expect(ok.body.accessToken).toBeTruthy();
    expect(ok.body.store.id).toBe(owner.storeId);
  });

  it('renovação gira o cookie e o antigo deixa de valer (e derruba a família)', async () => {
    const owner = await signup(t);
    const first = await t.http().post('/v1/auth/refresh').set('Cookie', owner.cookie).expect(200);
    expect(first.body.accessToken).toBeTruthy();
    const rotated = refreshCookieOf(first.headers['set-cookie']);
    expect(rotated).not.toBe(owner.cookie);

    // Reusar o cookie antigo é sinal de roubo: 401 e a família inteira cai.
    await t.http().post('/v1/auth/refresh').set('Cookie', owner.cookie).expect(401);
    await t.http().post('/v1/auth/refresh').set('Cookie', rotated).expect(401);
  });

  it('sair revoga a renovação', async () => {
    const owner = await signup(t);
    await t.http().post('/v1/auth/logout').set('Cookie', owner.cookie).expect(204);
    await t.http().post('/v1/auth/refresh').set('Cookie', owner.cookie).expect(401);
  });

  it('validação responde 422 com os campos', async () => {
    const res = await t
      .http()
      .post('/v1/auth/signup')
      .send({ name: 'A', email: 'nao-e-email', password: '123', store: { name: 'L', slug: 'admin' } })
      .expect(422);
    expect(res.body.code).toBe('VALIDATION');
    expect(Object.keys(res.body.fields)).toEqual(
      expect.arrayContaining(['name', 'email', 'password', 'store.name', 'store.slug']),
    );
  });

  it('e-mail e endereço de loja únicos', async () => {
    const owner = await signup(t);
    const dup = await t
      .http()
      .post('/v1/auth/signup')
      .send({ name: 'Outra', email: owner.email, password: 'senha-forte-123', store: { name: 'Outra', slug: 'outra-loja-x' } })
      .expect(409);
    expect(dup.body.code).toBe('EMAIL_TAKEN');
    const slug = await t.http().get('/v1/stores/slug-available?slug=outra-loja-x').expect(200);
    expect(slug.body.available).toBe(true);
  });

  describe('equipe e papéis', () => {
    it('staff opera o catálogo mas não mexe na loja nem na equipe', async () => {
      const owner = await signup(t);
      await t
        .http()
        .post('/v1/store/members')
        .set(bearer(owner.token))
        .send({ name: 'Ana Expedição', email: `ana${Date.now()}@exemplo.com`, role: 'staff', password: 'provisoria-123' })
        .expect(201)
        .then(async (r) => {
          const login = await t
            .http()
            .post('/v1/auth/login')
            .send({ email: r.body.email, password: 'provisoria-123' })
            .expect(200);
          const staff = login.body.accessToken as string;
          expect(login.body.role).toBe('staff');

          await t.http().get('/v1/products').set(bearer(staff)).expect(200);
          await t.http().patch('/v1/store').set(bearer(staff)).send({ name: 'Golpe' }).expect(403);
          await t.http().get('/v1/store/members').set(bearer(staff)).expect(403);

          // Removida da equipe, perde o acesso na hora (o token ainda não expirou).
          await t.http().delete(`/v1/store/members/${r.body.userId}`).set(bearer(owner.token)).expect(204);
          await t.http().get('/v1/products').set(bearer(staff)).expect(401);
        });
    });

    it('a loja não fica sem dono', async () => {
      const owner = await signup(t);
      const res = await t.http().delete(`/v1/store/members/${owner.userId}`).set(bearer(owner.token)).expect(409);
      expect(res.body.code).toBe('LAST_OWNER');
    });
  });
});
