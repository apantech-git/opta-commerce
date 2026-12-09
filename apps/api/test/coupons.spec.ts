import { formatBRL } from '@opta/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CreateOrderInput, OrdersService } from '../src/orders/orders.service.js';
import { bearer, createProduct, signup, startTestApp, type TestApp } from './helpers.js';

const address = { zip: '01310100', street: 'Avenida Paulista', number: '1000', district: 'Bela Vista', city: 'São Paulo', state: 'SP' };

let n = 0;
/** Pedido de 1 unidade (R$ 249,90) com frete de R$ 18,90. */
function orderInput(variantId: string, extra: Partial<CreateOrderInput> = {}, email?: string): CreateOrderInput {
  n += 1;
  return {
    customer: { name: 'Cliente Teste', email: email ?? `cliente${n}@exemplo.com` },
    address,
    items: [{ variantId, quantity: 1 }],
    shippingCents: 1890,
    payment: { method: 'pix' },
    ...extra,
  };
}

describe('cupons', () => {
  let t: TestApp;
  let orders: OrdersService;
  let token: string;
  let storeId: string;
  let variantId: string;

  const createCoupon = (body: Record<string, unknown>, status = 201) =>
    t.http().post('/v1/coupons').set(bearer(token)).send(body).expect(status);

  beforeAll(async () => {
    t = await startTestApp();
    orders = t.app.get(OrdersService);
    ({ token, storeId } = await signup(t));
    const p = await createProduct(t, token, {
      variants: [{ options: { Armação: 'Dourado' }, priceCents: 24990, stock: 50 }],
      options: [{ name: 'Armação', values: ['Dourado'] }],
    });
    variantId = p.variants[0]!.id;
  });
  afterAll(async () => {
    await t?.close();
  });

  it('cria, valida, edita e exclui um cupom', async () => {
    const res = await createCoupon({ code: ' bemvinda10 ', type: 'percent', value: 10, description: 'Boas-vindas' });
    expect(res.body).toMatchObject({ code: 'BEMVINDA10', type: 'percent', value: 10, state: 'active', usedCount: 0 });

    await createCoupon({ code: 'BEMVINDA10', type: 'fixed', value: 1000 }, 409);
    await createCoupon({ code: 'DEMAIS', type: 'percent', value: 120 }, 422);
    await createCoupon({ code: 'com espaço', type: 'free_shipping' }, 422);
    await createCoupon({ code: 'DATAS', type: 'fixed', value: 500, startsAt: '2026-12-10', endsAt: '2026-12-01' }, 422);

    const free = await createCoupon({ code: 'FRETE', type: 'free_shipping', value: 999 });
    expect(free.body.value).toBe(0);

    const paused = await t.http().patch(`/v1/coupons/${res.body.id}`).set(bearer(token)).send({ active: false }).expect(200);
    expect(paused.body.state).toBe('paused');
    // A edição valida o cupom inteiro: trocar para porcentagem com valor alto não passa.
    await t.http().patch(`/v1/coupons/${free.body.id}`).set(bearer(token)).send({ type: 'percent' }).expect(422);

    const list = await t.http().get('/v1/coupons').set(bearer(token)).expect(200);
    expect(list.body.items.map((c: { code: string }) => c.code)).toEqual(['FRETE', 'BEMVINDA10']);
    expect(list.body.summary.active).toBe(1);

    await t.http().delete(`/v1/coupons/${free.body.id}`).set(bearer(token)).expect(204);
    await t.http().get(`/v1/coupons/${free.body.id}`).set(bearer(token)).expect(404);
  });

  it('aplica porcentagem, valor fixo e frete grátis no pedido', async () => {
    await createCoupon({ code: 'DEZ', type: 'percent', value: 10 });
    await createCoupon({ code: 'MENOS30', type: 'fixed', value: 3000 });
    await createCoupon({ code: 'FRETEGRATIS', type: 'free_shipping' });

    const pct = await orders.create(storeId, orderInput(variantId, { couponCode: 'dez' }));
    expect(pct).toMatchObject({ subtotalCents: 24990, discountCents: 2499, totalCents: 24990 - 2499 + 1890, couponCode: 'DEZ' });

    const fixed = await orders.create(storeId, orderInput(variantId, { couponCode: 'MENOS30' }));
    expect(fixed).toMatchObject({ discountCents: 3000, totalCents: 24990 - 3000 + 1890 });

    const ship = await orders.create(storeId, orderInput(variantId, { couponCode: 'FRETEGRATIS' }));
    expect(ship).toMatchObject({ discountCents: 1890, totalCents: 24990 });

    await orders.markPaid(storeId, pct.id);
    const list = await t.http().get('/v1/coupons').set(bearer(token)).expect(200);
    const dez = list.body.items.find((c: { code: string }) => c.code === 'DEZ');
    // Usado em 1 pedido; só o pago conta como venda.
    expect(dez).toMatchObject({ usedCount: 1, stats: { orders: 1, revenueCents: pct.totalCents, discountCents: 2499 } });
    expect(list.body.summary).toMatchObject({ orders: 1, revenueCents: pct.totalCents, share: 1 });
  });

  it('recusa cupom fora das regras, sem gravar o pedido', async () => {
    const now = Date.now();
    await createCoupon({ code: 'MINIMO', type: 'fixed', value: 1000, minSubtotalCents: 30000 });
    await createCoupon({ code: 'VENCIDO', type: 'percent', value: 5, endsAt: new Date(now - 60_000).toISOString() });
    await createCoupon({ code: 'FUTURO', type: 'percent', value: 5, startsAt: new Date(now + 86_400_000).toISOString() });
    const paused = await createCoupon({ code: 'PAUSADO', type: 'percent', value: 5, active: false });

    const refused = async (code: string, message: string) => {
      await expect(orders.create(storeId, orderInput(variantId, { couponCode: code }))).rejects.toMatchObject({
        response: { code: 'VALIDATION', message, fields: { couponCode: message } },
      });
    };
    await refused('MINIMO', `Cupom válido em compras a partir de ${formatBRL(30000)} em produtos.`);
    await refused('VENCIDO', 'Este cupom expirou.');
    await refused('FUTURO', 'Este cupom ainda não começou a valer.');
    await refused('PAUSADO', 'Este cupom não está valendo agora.');
    await refused('NAOEXISTE', 'Cupom não encontrado.');

    // Nenhum pedido recusado reservou estoque.
    const p = await t.http().get('/v1/coupons').set(bearer(token)).expect(200);
    expect(p.body.items.find((c: { id: string }) => c.id === paused.body.id).usedCount).toBe(0);
  });

  it('respeita o limite de usos mesmo com pedidos ao mesmo tempo', async () => {
    const c = await createCoupon({ code: 'SOTRES', type: 'percent', value: 15, maxUses: 3 });
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () => orders.create(storeId, orderInput(variantId, { couponCode: 'SOTRES' }))),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    const after = await t.http().get(`/v1/coupons/${c.body.id}`).set(bearer(token)).expect(200);
    expect(after.body).toMatchObject({ usedCount: 3, state: 'exhausted' });

    // Cancelar um pedido devolve o uso, e o cupom volta a valer.
    const ok = results.find((r) => r.status === 'fulfilled') as PromiseFulfilledResult<{ id: string }>;
    await orders.changeStatus(storeId, ok.value.id, { status: 'canceled', note: '' });
    const back = await t.http().get(`/v1/coupons/${c.body.id}`).set(bearer(token)).expect(200);
    expect(back.body).toMatchObject({ usedCount: 2, state: 'active' });

    // Usado em pedido: não exclui, só pausa.
    await t.http().delete(`/v1/coupons/${c.body.id}`).set(bearer(token)).expect(409);
  });

  it('uma vez por cliente e só na primeira compra', async () => {
    await createCoupon({ code: 'UMAVEZ', type: 'percent', value: 10, oncePerCustomer: true });
    await createCoupon({ code: 'PRIMEIRA', type: 'percent', value: 10, firstOrderOnly: true });

    await orders.create(storeId, orderInput(variantId, { couponCode: 'UMAVEZ' }, 'ana@exemplo.com'));
    await expect(
      orders.create(storeId, orderInput(variantId, { couponCode: 'umavez' }, 'ANA@exemplo.com')),
    ).rejects.toMatchObject({ response: { message: 'Você já usou este cupom.' } });

    // Ana já tem pedido; Bia é nova.
    await expect(
      orders.create(storeId, orderInput(variantId, { couponCode: 'PRIMEIRA' }, 'ana@exemplo.com')),
    ).rejects.toMatchObject({ response: { message: 'Este cupom vale só na primeira compra.' } });
    const bia = await orders.create(storeId, orderInput(variantId, { couponCode: 'PRIMEIRA' }, 'bia@exemplo.com'));
    expect(bia.couponCode).toBe('PRIMEIRA');
  });

  it('cupom de uma loja não existe para outra', async () => {
    const c = await createCoupon({ code: 'SOMINHA', type: 'percent', value: 10 });
    const other = await signup(t, 'outra');
    await t.http().get(`/v1/coupons/${c.body.id}`).set(bearer(other.token)).expect(404);
    await t.http().patch(`/v1/coupons/${c.body.id}`).set(bearer(other.token)).send({ active: false }).expect(404);
    const list = await t.http().get('/v1/coupons').set(bearer(other.token)).expect(200);
    expect(list.body.items).toEqual([]);

    const p = await createProduct(t, other.token);
    await expect(orders.create(other.storeId, orderInput(p.variants[0]!.id, { couponCode: 'SOMINHA' }))).rejects.toMatchObject({
      response: { message: 'Cupom não encontrado.' },
    });
  });
});
