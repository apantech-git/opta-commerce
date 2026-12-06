import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, createProduct, signup, startTestApp, type TestApp } from './helpers.js';

describe('catálogo e estoque', () => {
  let t: TestApp;
  let token: string;

  beforeAll(async () => {
    t = await startTestApp();
    ({ token } = await signup(t));
  });
  afterAll(async () => {
    await t?.close();
  });

  it('cria produto com variações e registra o saldo inicial', async () => {
    const p = await createProduct(t, token);
    expect(p.variants).toHaveLength(2);
    const moves = await t.http().get(`/v1/stock/movements?variantId=${p.variants[0].id}`).set(bearer(token)).expect(200);
    expect(moves.body.items[0]).toMatchObject({ type: 'initial', delta: 10, balanceAfter: 10 });
  });

  it('recusa variação que não bate com as opções', async () => {
    await t
      .http()
      .post('/v1/products')
      .set(bearer(token))
      .send({
        name: 'Óculos Clubmaster',
        options: [{ name: 'Armação', values: ['Preto'] }],
        variants: [{ options: { Lente: 'Azul' }, priceCents: 100 }],
      })
      .expect(422);
  });

  it('recusa preço em reais (float)', async () => {
    const res = await t
      .http()
      .post('/v1/products')
      .set(bearer(token))
      .send({ name: 'Float', variants: [{ priceCents: 49.9 }] })
      .expect(422);
    expect(res.body.fields).toHaveProperty(['variants.0.priceCents']);
  });

  it('lista com faixa de preço, total em estoque e estoque baixo', async () => {
    const p = await createProduct(t, token, { name: 'Óculos de sol Gatinho Retrô' });
    const res = await t.http().get('/v1/products?search=gatinho').set(bearer(token)).expect(200);
    const item = res.body.items.find((i: { id: string }) => i.id === p.id);
    expect(item).toMatchObject({
      priceRange: { minCents: 24990, maxCents: 27990 },
      stockTotal: 12,
      variantsCount: 2,
      lowStock: true,
    });
  });

  it('saída maior que o disponível é recusada; estoque nunca fica negativo', async () => {
    const p = await createProduct(t, token, { name: 'Estojo rígido com flanela' });
    const variantId = p.variants[1].id; // saldo 2
    const res = await t
      .http()
      .post('/v1/stock/adjustments')
      .set(bearer(token))
      .send({ variantId, type: 'out', quantity: 3, reason: 'perda' })
      .expect(409);
    expect(res.body.code).toBe('INSUFFICIENT_STOCK');

    // Várias saídas ao mesmo tempo: só as que cabem no saldo passam.
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        t.http().post('/v1/stock/adjustments').set(bearer(token)).send({ variantId, type: 'out', quantity: 1, reason: 'perda' }),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(2);
    const detail = await t.http().get(`/v1/products/${p.id}`).set(bearer(token)).expect(200);
    expect(detail.body.variants[1].stock).toBe(0);
  });

  it('entrada e contagem gravam o histórico com quem fez', async () => {
    const p = await createProduct(t, token, { name: 'Armação Quadrada Acetato' });
    const variantId = p.variants[0].id; // saldo 10
    await t.http().post('/v1/stock/adjustments').set(bearer(token)).send({ variantId, type: 'in', quantity: 5, reason: 'compra' }).expect(201);
    const set = await t
      .http()
      .post('/v1/stock/adjustments')
      .set(bearer(token))
      .send({ variantId, type: 'set', quantity: 12, reason: 'inventario', note: 'Contagem de dezembro' })
      .expect(201);
    expect(set.body.stock).toBe(12);
    const moves = await t.http().get(`/v1/stock/movements?variantId=${variantId}`).set(bearer(token)).expect(200);
    expect(moves.body.items.map((m: { type: string; delta: number }) => [m.type, m.delta])).toEqual([
      ['set', -3],
      ['in', 5],
      ['initial', 10],
    ]);
    expect(moves.body.items[0].user.name).toMatch(/^Dona /);
    expect(moves.body.items[0]).toMatchObject({ productName: 'Armação Quadrada Acetato', variantLabel: 'Dourado' });
    const balances = await t.http().get('/v1/stock?search=quadrada').set(bearer(token)).expect(200);
    expect(balances.body.items[0]).toHaveProperty('cover', null);
  });

  it('editar o produto não muda o saldo; variação fora da lista é desativada', async () => {
    const p = await createProduct(t, token, { name: 'Armação Redonda Vintage' });
    const res = await t
      .http()
      .patch(`/v1/products/${p.id}`)
      .set(bearer(token))
      .send({
        variants: [{ id: p.variants[0].id, options: { Armação: 'Dourado' }, priceCents: 25990, stock: 999 }],
      })
      .expect(200);
    const [kept, dropped] = res.body.variants;
    expect(kept).toMatchObject({ priceCents: 25990, stock: 10, active: true });
    expect(dropped).toMatchObject({ active: false });
  });

  it('SKU é único na loja', async () => {
    const sku = `SKU-${Date.now()}`;
    await createProduct(t, token, { name: 'Um', options: [], variants: [{ priceCents: 100, sku }] });
    const res = await t
      .http()
      .post('/v1/products')
      .set(bearer(token))
      .send({ name: 'Dois', variants: [{ priceCents: 100, sku }] })
      .expect(409);
    expect(res.body.code).toBe('SKU_TAKEN');
  });

  it('foto: converte para WebP, serve pela URL pública e entra no produto', async () => {
    const sharp = (await import('sharp')).default;
    const jpg = await sharp({ create: { width: 3000, height: 1500, channels: 3, background: '#c9c8c2' } }).jpeg().toBuffer();
    const up = await t.http().post('/v1/uploads/images').set(bearer(token)).attach('file', jpg, 'foto.jpg').expect(201);
    expect(up.body).toMatchObject({ width: 2000, height: 1000 });
    const path = new URL(up.body.url).pathname;
    const file = await t.http().get(path).expect(200);
    expect(file.headers['content-type']).toBe('image/webp');

    const p = await createProduct(t, token, {
      name: 'Com foto',
      options: [],
      variants: [{ priceCents: 100 }],
      images: [{ id: up.body.id, alt: 'Frente' }],
    });
    const list = await t.http().get('/v1/products?search=com foto').set(bearer(token)).expect(200);
    expect(list.body.items.find((i: { id: string }) => i.id === p.id).cover).toBe(up.body.url);
    await t.http().delete(`/v1/uploads/images/${up.body.id}`).set(bearer(token)).expect(409);

    await t.http().post('/v1/uploads/images').set(bearer(token)).attach('file', Buffer.from('não é imagem'), 'x.png').expect(415);
  });
});
