import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, createProduct, signup, startTestApp, type TestApp } from './helpers.js';

describe('loja pública: catálogo, produto e sacola', () => {
  let t: TestApp;
  let token: string;
  let slug: string;
  let aviador: { id: string; variants: { id: string }[] };
  let estojo: { id: string; variants: { id: string }[] };
  const base = () => `/v1/public/storefront/${slug}`;

  beforeAll(async () => {
    t = await startTestApp();
    const s = await signup(t, 'vitrine-publica');
    token = s.token;
    slug = (await t.http().get('/v1/store').set(bearer(token)).expect(200)).body.slug;
    const cat = (await t.http().post('/v1/categories').set(bearer(token)).send({ name: 'Óculos de sol' }).expect(201)).body as { id: string; slug: string };
    aviador = await createProduct(t, token, { name: 'Aviador', categoryIds: [cat.id] });
    estojo = await createProduct(t, token, {
      name: 'Estojo rígido',
      options: [],
      variants: [{ options: {}, priceCents: 6900, stock: 3 }],
    });
    await createProduct(t, token, { name: 'Rascunho', status: 'draft' });
  });
  afterAll(async () => {
    await t?.close();
  });

  it('lista o catálogo com filtro, busca, ordem e categorias', async () => {
    const all = (await t.http().get(`${base()}/products?sort=price-asc`).expect(200)).body;
    expect(all.products.map((p: { name: string }) => p.name)).toEqual(['Estojo rígido', 'Aviador']);
    expect(all).toMatchObject({ total: 2, page: 1, pages: 1 });
    expect(all.categories).toEqual([expect.objectContaining({ slug: 'oculos-de-sol', count: 1 })]);
    // Produto de variação única ganha o atalho para a sacola.
    expect(all.products[0].variantId).toBe(estojo.variants[0]!.id);
    expect(all.products[1].variantId).toBeNull();

    const cat = (await t.http().get(`${base()}/products?category=oculos-de-sol`).expect(200)).body;
    expect(cat.category).toMatchObject({ name: 'Óculos de sol' });
    expect(cat.products).toHaveLength(1);

    const search = (await t.http().get(`${base()}/products?q=estojo`).expect(200)).body;
    expect(search.products.map((p: { name: string }) => p.name)).toEqual(['Estojo rígido']);

    await t.http().get(`${base()}/products?category=nao-existe`).expect(404);
    await t.http().get(`${base()}/products?sort=aleatorio`).expect(422);
  });

  it('mostra o produto ativo com variações e esconde o rascunho', async () => {
    const res = (await t.http().get(`${base()}/products/aviador`).expect(200)).body;
    expect(res.product).toMatchObject({ name: 'Aviador', options: [{ name: 'Armação', values: ['Dourado', 'Prata'] }] });
    expect(res.product.variants).toEqual([
      expect.objectContaining({ options: { Armação: 'Dourado' }, priceCents: 24990, stock: 10 }),
      expect.objectContaining({ options: { Armação: 'Prata' }, priceCents: 27990, stock: 2 }),
    ]);
    expect(res.related.map((p: { name: string }) => p.name)).not.toContain('Aviador');
    await t.http().get(`${base()}/products/rascunho`).expect(404);
  });

  it('calcula a sacola com o preço e o estoque da loja', async () => {
    const [dourado, prata] = aviador.variants;
    const res = (
      await t
        .http()
        .post(`${base()}/cart`)
        .send({
          items: [
            { variantId: dourado!.id, quantity: 2 },
            { variantId: prata!.id, quantity: 5 },
            { variantId: '64b000000000000000000000', quantity: 1 },
          ],
        })
        .expect(200)
    ).body;
    expect(res.lines[0]).toMatchObject({ status: 'ok', quantity: 2, unitPriceCents: 24990, variantLabel: 'Dourado' });
    expect(res.lines[1]).toMatchObject({ status: 'reduced', requested: 5, quantity: 2 });
    expect(res.lines[2]).toMatchObject({ status: 'removed' });
    expect(res).toMatchObject({ count: 4, subtotalCents: 2 * 24990 + 2 * 27990 });

    // Variação de outra loja não entra.
    const other = await signup(t, 'outra-vitrine');
    const foreign = await createProduct(t, other.token, { name: 'De outra loja' });
    const cross = (await t.http().post(`${base()}/cart`).send({ items: [{ variantId: foreign.variants[0]!.id, quantity: 1 }] }).expect(200)).body;
    expect(cross.lines[0]).toMatchObject({ status: 'removed' });

    await t.http().post(`${base()}/cart`).send({ items: [{ variantId: dourado!.id, quantity: 0 }] }).expect(422);
  });
});
