import { PasswordHasher } from '@nestjs/authentication';
import { getModelToken } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { USER_MODEL, type User } from '../src/users/user.schema.js';
import { bearer, createProduct, signup, startTestApp, type TestApp } from './helpers.js';

describe('administração da plataforma (Opta)', () => {
  let t: TestApp;
  let users: Model<User>;
  let ana: Awaited<ReturnType<typeof signup>>;
  let bia: Awaited<ReturnType<typeof signup>>;
  let admin = '';
  let anaSlug = '';

  beforeAll(async () => {
    t = await startTestApp();
    users = t.app.get(getModelToken(USER_MODEL));
    ana = await signup(t, 'ana');
    bia = await signup(t, 'bia');
    await createProduct(t, ana.token);
    anaSlug = (await t.http().get('/v1/auth/me').set(bearer(ana.token)).expect(200)).body.store.slug;

    const hasher = t.app.get(PasswordHasher);
    await users.create({
      email: 'master@opta.test',
      name: 'Master Opta',
      passwordHash: await hasher.hash('senha-master-123'),
      platformRole: 'admin',
    });
    const res = await t
      .http()
      .post('/v1/auth/login')
      .send({ email: 'master@opta.test', password: 'senha-master-123' })
      .expect(200);
    admin = res.body.accessToken;
    expect(res.body).toMatchObject({ platform: true, user: { email: 'master@opta.test' } });
    expect(res.body.store).toBeUndefined();
  });
  afterAll(async () => {
    await t?.close();
  });

  it('/auth/me da sessão da plataforma não tem loja', async () => {
    const me = (await t.http().get('/v1/auth/me').set(bearer(admin)).expect(200)).body;
    expect(me).toEqual({ user: expect.objectContaining({ name: 'Master Opta' }), platform: true });
  });

  it('só a equipe da Opta acessa; a sessão da plataforma não entra nas rotas de loja', async () => {
    await t.http().get('/v1/admin/overview').expect(401);
    await t.http().get('/v1/admin/overview').set(bearer(ana.token)).expect(403);
    await t.http().get(`/v1/admin/stores/${ana.storeId}`).set(bearer(ana.token)).expect(403);
    await t.http().get('/v1/products').set(bearer(admin)).expect(403);
    await t.http().get('/v1/store').set(bearer(admin)).expect(403);
  });

  it('visão geral soma todas as lojas', async () => {
    const o = (await t.http().get('/v1/admin/overview').set(bearer(admin)).expect(200)).body;
    expect(o.stores).toMatchObject({ total: 2, live: 2, suspended: 0, new30: 2, setupDone: 0 });
    expect(o.days).toHaveLength(30);
    expect(o.newest.map((s: { id: string }) => s.id).sort()).toEqual([ana.storeId, bia.storeId].sort());
  });

  it('lista com busca, filtro e os números de cada loja', async () => {
    const all = (await t.http().get('/v1/admin/stores').set(bearer(admin)).expect(200)).body;
    expect(all.total).toBe(2);
    const row = all.items.find((r: { id: string }) => r.id === ana.storeId);
    expect(row).toMatchObject({
      owner: { email: ana.email },
      members: 1,
      products: 1,
      payments: 'none',
      setup: { done: 1, total: 5 },
      status: 'live',
    });

    const found = (await t.http().get(`/v1/admin/stores?search=${anaSlug}`).set(bearer(admin)).expect(200)).body;
    expect(found.items.map((r: { id: string }) => r.id)).toEqual([ana.storeId]);
    const byOwner = (await t.http().get(`/v1/admin/stores?search=${bia.email}`).set(bearer(admin)).expect(200)).body;
    expect(byOwner.items.map((r: { id: string }) => r.id)).toEqual([bia.storeId]);
    await t.http().get('/v1/admin/stores?status=nada').set(bearer(admin)).expect(422);
  });

  it('ficha da loja não expõe a chave do Asaas', async () => {
    const d = (await t.http().get(`/v1/admin/stores/${ana.storeId}`).set(bearer(admin)).expect(200)).body;
    expect(d.store).toMatchObject({ id: ana.storeId, slug: anaSlug, status: 'live' });
    expect(d.team).toEqual([expect.objectContaining({ email: ana.email, role: 'owner' })]);
    expect(d.setup.map((s: { key: string }) => s.key)).toEqual(['profile', 'address', 'products', 'appearance', 'payments']);
    expect(d.months).toHaveLength(12);
    const json = JSON.stringify(d);
    expect(json).not.toContain('apiKeySealed');
    expect(json).not.toContain('walletId');
    await t.http().get('/v1/admin/stores/64b000000000000000000000').set(bearer(admin)).expect(404);
  });

  it('suspender tira a loja do ar e avisa a equipe; reativar volta', async () => {
    await t.http().post(`/v1/admin/stores/${ana.storeId}/suspend`).set(bearer(admin)).send({ reason: 'oi' }).expect(422);
    const s = (
      await t
        .http()
        .post(`/v1/admin/stores/${ana.storeId}/suspend`)
        .set(bearer(admin))
        .send({ reason: 'Documentação pendente' })
        .expect(200)
    ).body;
    expect(s.store).toMatchObject({ status: 'suspended', suspension: { reason: 'Documentação pendente', by: 'master@opta.test' } });
    await t.http().post(`/v1/admin/stores/${ana.storeId}/suspend`).set(bearer(admin)).send({ reason: 'De novo, não' }).expect(409);

    await t.http().get(`/v1/public/storefront/${anaSlug}`).expect(404);
    const notices = (await t.http().get('/v1/notifications').set(bearer(ana.token)).expect(200)).body;
    expect(notices.items[0]).toMatchObject({ kind: 'action', title: 'Loja suspensa pela Opta' });
    expect(notices.items[0].body).toContain('Documentação pendente.');

    const o = (await t.http().get('/v1/admin/overview').set(bearer(admin)).expect(200)).body;
    expect(o.stores.suspended).toBe(1);
    expect(o.attention[0]).toMatchObject({ kind: 'suspended', store: { id: ana.storeId } });

    await t.http().post(`/v1/admin/stores/${ana.storeId}/reactivate`).set(bearer(admin)).expect(200);
    await t.http().post(`/v1/admin/stores/${ana.storeId}/reactivate`).set(bearer(admin)).expect(409);
    await t.http().get(`/v1/public/storefront/${anaSlug}`).expect(200);
  });

  it('a lojista não suspende lojas', async () => {
    await t.http().post(`/v1/admin/stores/${bia.storeId}/suspend`).set(bearer(ana.token)).send({ reason: 'Teste de acesso' }).expect(403);
  });

  it('tirar o acesso de admin corta a sessão na hora', async () => {
    await users.updateOne({ email: 'master@opta.test' }, { $unset: { platformRole: 1 } });
    await t.http().get('/v1/admin/overview').set(bearer(admin)).expect(401);
  });
});
