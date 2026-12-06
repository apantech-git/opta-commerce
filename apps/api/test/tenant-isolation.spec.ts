import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, createProduct, signup, startTestApp, type TestApp } from './helpers.js';

/**
 * Isolamento entre lojas: uma loja nunca vê nem altera dados de outra,
 * mesmo sabendo os ids. Regra do projeto (CLAUDE.md).
 */
describe('isolamento entre lojas', () => {
  let t: TestApp;
  let a: Awaited<ReturnType<typeof signup>>;
  let b: Awaited<ReturnType<typeof signup>>;
  let productA: Awaited<ReturnType<typeof createProduct>>;
  let categoryA: string;

  beforeAll(async () => {
    t = await startTestApp();
    a = await signup(t, 'a');
    b = await signup(t, 'b');
    const cat = await t.http().post('/v1/categories').set(bearer(a.token)).send({ name: 'Óculos de sol' }).expect(201);
    categoryA = cat.body.id;
    productA = await createProduct(t, a.token, { categoryIds: [categoryA] });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('cada token enxerga só a própria loja', async () => {
    const res = await t.http().get('/v1/store').set(bearer(b.token)).expect(200);
    expect(res.body.id).toBe(b.storeId);
  });

  it('a lista de produtos de B não traz os de A', async () => {
    const res = await t.http().get('/v1/products').set(bearer(b.token)).expect(200);
    expect(res.body.total).toBe(0);
    const own = await t.http().get('/v1/products').set(bearer(a.token)).expect(200);
    expect(own.body.items.map((p: { id: string }) => p.id)).toEqual([productA.id]);
  });

  it('B não lê, edita nem arquiva produto de A pelo id', async () => {
    await t.http().get(`/v1/products/${productA.id}`).set(bearer(b.token)).expect(404);
    await t.http().patch(`/v1/products/${productA.id}`).set(bearer(b.token)).send({ name: 'Invadido' }).expect(404);
    await t.http().delete(`/v1/products/${productA.id}`).set(bearer(b.token)).expect(404);
    const still = await t.http().get(`/v1/products/${productA.id}`).set(bearer(a.token)).expect(200);
    expect(still.body.name).toBe('Óculos de sol Aviador Clássico');
    expect(still.body.status).toBe('active');
  });

  it('B não mexe no estoque de A nem vê o histórico', async () => {
    const variantId = productA.variants[0].id;
    await t
      .http()
      .post('/v1/stock/adjustments')
      .set(bearer(b.token))
      .send({ variantId, type: 'out', quantity: 1, reason: 'perda' })
      .expect(404);
    await t.http().patch(`/v1/stock/${variantId}`).set(bearer(b.token)).send({ minStock: 99 }).expect(404);

    const list = await t.http().get('/v1/stock').set(bearer(b.token)).expect(200);
    expect(list.body.total).toBe(0);
    const moves = await t.http().get(`/v1/stock/movements?variantId=${variantId}`).set(bearer(b.token)).expect(200);
    expect(moves.body.total).toBe(0);
  });

  it('B não usa categoria de A num produto, nem a vê ou apaga', async () => {
    const res = await t.http().get('/v1/categories').set(bearer(b.token)).expect(200);
    expect(res.body).toEqual([]);
    await t.http().delete(`/v1/categories/${categoryA}`).set(bearer(b.token)).expect(404);
    await t
      .http()
      .post('/v1/products')
      .set(bearer(b.token))
      .send({ name: 'Produto B', categoryIds: [categoryA], variants: [{ priceCents: 100 }] })
      .expect(422);
  });

  it('B não usa nem apaga foto de A', async () => {
    const png = await import('sharp').then(({ default: sharp }) =>
      sharp({ create: { width: 4, height: 4, channels: 3, background: '#000' } }).png().toBuffer(),
    );
    const up = await t
      .http()
      .post('/v1/uploads/images')
      .set(bearer(a.token))
      .attach('file', png, 'foto.png')
      .expect(201);
    await t.http().delete(`/v1/uploads/images/${up.body.id}`).set(bearer(b.token)).expect(404);
    await t
      .http()
      .post('/v1/products')
      .set(bearer(b.token))
      .send({ name: 'Com foto alheia', images: [{ id: up.body.id }], variants: [{ priceCents: 100 }] })
      .expect(422);
  });

  it('um token com a loja de A trocada à força não passa', async () => {
    // B tenta trocar a loja ativa para a de A: não é membro.
    await t
      .http()
      .post('/v1/auth/switch-store')
      .set(bearer(b.token))
      .set('Cookie', b.cookie)
      .send({ storeId: a.storeId })
      .expect(403);
  });
});
