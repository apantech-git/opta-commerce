import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CreateOrderInput, OrdersService } from '../src/orders/orders.service.js';
import { bearer, createProduct, signup, startTestApp, type TestApp } from './helpers.js';

const address = {
  zip: '01310-100',
  street: 'Avenida Paulista',
  number: '1000',
  district: 'Bela Vista',
  city: 'São Paulo',
  state: 'sp',
};

function orderInput(variantId: string, quantity: number, extra: Partial<CreateOrderInput> = {}): CreateOrderInput {
  return {
    customer: { name: 'Camila Ribeiro', email: 'Camila@Exemplo.com', phone: '(11) 98888-7777' },
    address,
    items: [{ variantId, quantity }],
    shippingCents: 1890,
    payment: { method: 'pix' },
    shipping: { carrier: 'Correios', service: 'PAC', deadlineDays: 6 },
    ...extra,
  };
}

describe('pedidos e clientes', () => {
  let t: TestApp;
  let orders: OrdersService;
  let token: string;
  let storeId: string;
  let userId: string;

  beforeAll(async () => {
    t = await startTestApp();
    orders = t.app.get(OrdersService);
    ({ token, storeId, userId } = await signup(t));
  });
  afterAll(async () => {
    await t?.close();
  });

  const stockOf = async (productId: string, i: number) => {
    const res = await t.http().get(`/v1/products/${productId}`).set(bearer(token)).expect(200);
    return res.body.variants[i] as { stock: number; reserved: number; available: number };
  };

  it('cria o pedido aguardando pagamento, reserva o estoque e cria o cliente', async () => {
    const p = await createProduct(t, token);
    const order = await orders.create(storeId, orderInput(p.variants[0].id, 2));

    expect(order).toMatchObject({
      number: 1001,
      status: 'pending',
      subtotalCents: 49980,
      shippingCents: 1890,
      totalCents: 51870,
      platformFeeCents: 1037,
      itemsCount: 2,
      next: ['canceled'],
    });
    expect(order.customer.email).toBe('camila@exemplo.com');
    expect(order.shipping.address.state).toBe('SP');
    expect(order.items[0]).toMatchObject({ name: 'Óculos de sol Aviador Clássico', variantLabel: 'Dourado', quantity: 2 });
    expect(await stockOf(p.id, 0)).toMatchObject({ stock: 10, reserved: 2, available: 8 });

    const second = await orders.create(storeId, orderInput(p.variants[0].id, 1));
    expect(second.number).toBe(1002);
    // Mesmo e-mail: mesmo cliente. Nada pago ainda, então sem compras contadas.
    expect(second.customer.id).toBe(order.customer.id);
    const c = await t.http().get(`/v1/customers/${order.customer.id}`).set(bearer(token)).expect(200);
    expect(c.body).toMatchObject({ ordersCount: 0, totalSpentCents: 0, phone: '11988887777' });
    expect(c.body.orders).toHaveLength(2);
  });

  it('sem estoque para um item, nada é reservado', async () => {
    const p = await createProduct(t, token, { name: 'Óculos Redondo Vintage' });
    const input = orderInput(p.variants[0].id, 1, {
      items: [
        { variantId: p.variants[0].id, quantity: 1 },
        { variantId: p.variants[1].id, quantity: 3 }, // saldo 2
      ],
    });
    await expect(orders.create(storeId, input)).rejects.toMatchObject({ response: { code: 'INSUFFICIENT_STOCK' } });
    expect(await stockOf(p.id, 0)).toMatchObject({ reserved: 0, available: 10 });
  });

  it('pedidos ao mesmo tempo nunca reservam além do disponível', async () => {
    const p = await createProduct(t, token, { name: 'Óculos Gatinho Retrô' });
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => orders.create(storeId, orderInput(p.variants[1].id, 1))),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    expect(await stockOf(p.id, 1)).toMatchObject({ stock: 2, reserved: 2, available: 0 });
  });

  it('pagamento baixa o estoque com histórico e conta a compra do cliente', async () => {
    const p = await createProduct(t, token, { name: 'Óculos Clubmaster' });
    const created = await orders.create(storeId, orderInput(p.variants[0].id, 3, { customer: { name: 'Rafael Moura', email: 'rafael@exemplo.com' } }));
    const paid = await orders.markPaid(storeId, created.id);
    expect(paid.status).toBe('paid');
    expect(paid.payment.paidAt).toBeTruthy();
    expect(await stockOf(p.id, 0)).toMatchObject({ stock: 7, reserved: 0, available: 7 });

    const moves = await t.http().get(`/v1/stock/movements?variantId=${p.variants[0].id}`).set(bearer(token)).expect(200);
    expect(moves.body.items[0]).toMatchObject({ type: 'sale', delta: -3, balanceAfter: 7, orderId: created.id });

    const c = await t.http().get(`/v1/customers/${created.customer.id}`).set(bearer(token)).expect(200);
    expect(c.body).toMatchObject({ ordersCount: 1, totalSpentCents: created.totalCents, averageTicketCents: created.totalCents });

    await expect(orders.markPaid(storeId, created.id)).rejects.toMatchObject({ response: { code: 'INVALID_STATUS' } });
  });

  it('a equipe separa, envia com rastreio e marca como entregue', async () => {
    const p = await createProduct(t, token, { name: 'Óculos Hexagonal' });
    const { id } = await orders.create(storeId, orderInput(p.variants[0].id, 1));
    await orders.markPaid(storeId, id);

    const go = (body: object) => t.http().post(`/v1/orders/${id}/status`).set(bearer(token)).send(body);
    expect((await go({ status: 'delivered' }).expect(409)).body.code).toBe('INVALID_STATUS');
    await go({ status: 'preparing' }).expect(200);
    const shipped = await go({ status: 'shipped', trackingCode: 'qb123456789br' }).expect(200);
    expect(shipped.body.shipping).toMatchObject({ trackingCode: 'QB123456789BR' });
    expect(shipped.body.shipping.shippedAt).toBeTruthy();
    const done = await go({ status: 'delivered' }).expect(200);
    expect(done.body.next).toEqual([]);
    expect(done.body.events.map((e: { status: string }) => e.status)).toEqual([
      'pending',
      'paid',
      'preparing',
      'shipped',
      'delivered',
    ]);
    expect(done.body.events[2].user).toMatchObject({ id: userId });
    await go({ status: 'canceled' }).expect(409);
  });

  it('cancelar libera a reserva; cancelar pago devolve ao estoque e tira dos números do cliente', async () => {
    const p = await createProduct(t, token, { name: 'Óculos Esportivo' });
    const pending = await orders.create(storeId, orderInput(p.variants[0].id, 2));
    await t.http().post(`/v1/orders/${pending.id}/status`).set(bearer(token)).send({ status: 'canceled', note: 'Pix expirou' }).expect(200);
    expect(await stockOf(p.id, 0)).toMatchObject({ stock: 10, reserved: 0 });

    const input = orderInput(p.variants[0].id, 4, { customer: { name: 'Juliana Prado', email: 'juliana@exemplo.com' } });
    const paid = await orders.markPaid(storeId, (await orders.create(storeId, input)).id);
    expect(await stockOf(p.id, 0)).toMatchObject({ stock: 6, reserved: 0 });
    const res = await t
      .http()
      .post(`/v1/orders/${paid.id}/status`)
      .set(bearer(token))
      .send({ status: 'canceled', note: 'Cliente desistiu' })
      .expect(200);
    expect(res.body).toMatchObject({ status: 'canceled', cancelReason: 'Cliente desistiu' });
    expect(await stockOf(p.id, 0)).toMatchObject({ stock: 10, reserved: 0 });
    const c = await t.http().get(`/v1/customers/${paid.customer.id}`).set(bearer(token)).expect(200);
    expect(c.body).toMatchObject({ ordersCount: 0, totalSpentCents: 0 });
    const moves = await t.http().get(`/v1/stock/movements?variantId=${p.variants[0].id}`).set(bearer(token)).expect(200);
    expect(moves.body.items[0]).toMatchObject({ type: 'cancel', delta: 4, balanceAfter: 10 });
  });

  it('lista com filtro, busca por número ou nome e resumo por status', async () => {
    const all = await t.http().get('/v1/orders?limit=100').set(bearer(token)).expect(200);
    expect(all.body.total).toBeGreaterThan(5);
    expect(all.body.items[0].placedAt >= all.body.items[1].placedAt).toBe(true);

    const toShip = await t.http().get('/v1/orders?status=to_ship').set(bearer(token)).expect(200);
    expect(toShip.body.items.every((o: { status: string }) => ['paid', 'preparing'].includes(o.status))).toBe(true);

    const byNumber = await t.http().get('/v1/orders?search=%231001').set(bearer(token)).expect(200);
    expect(byNumber.body.items).toHaveLength(1);
    expect(byNumber.body.items[0].number).toBe(1001);

    const byName = await t.http().get('/v1/orders?search=rafael').set(bearer(token)).expect(200);
    expect(byName.body.items.every((o: { customer: { name: string } }) => o.customer.name === 'Rafael Moura')).toBe(true);

    const summary = await t.http().get('/v1/orders/summary').set(bearer(token)).expect(200);
    expect(summary.body.total).toBe(all.body.total);
    expect(summary.body.toShip).toBe(summary.body.paid + summary.body.preparing);
  });

  it('clientes: busca, ordenação por gasto e resumo', async () => {
    const res = await t.http().get('/v1/customers?sort=spent').set(bearer(token)).expect(200);
    expect(res.body.items[0].name).toBe('Rafael Moura');
    expect(res.body.items[0].city).toBe('São Paulo/SP');
    const search = await t.http().get('/v1/customers?search=juliana').set(bearer(token)).expect(200);
    expect(search.body.items).toHaveLength(1);
    const summary = await t.http().get('/v1/customers/summary').set(bearer(token)).expect(200);
    // Contam a compra do Rafael e a entregue da Camila; a da Juliana foi cancelada.
    const spent = res.body.items.reduce((s: number, c: { totalSpentCents: number }) => s + c.totalSpentCents, 0);
    expect(summary.body).toMatchObject({ total: 3, returning: 0, newLast30: 3, totalSpentCents: spent, averageTicketCents: Math.round(spent / 2) });
  });

  it('pedidos trazem miniaturas dos itens; resumo do estoque soma unidades, valor, baixo e esgotado', async () => {
    const list = await t.http().get('/v1/orders?limit=1').set(bearer(token)).expect(200);
    expect(list.body.items[0].thumbs).toEqual([null]); // produto de teste sem foto

    const fresh = await signup(t, 'resumo');
    const p = await createProduct(t, fresh.token); // 10 × 249,90 (mín. 3) e 2 × 279,90 (mín. 3: baixo)
    await t.http().post('/v1/stock/adjustments').set(bearer(fresh.token)).send({ variantId: p.variants[1].id, type: 'out', quantity: 2, reason: 'perda' }).expect(201);
    const s = await t.http().get('/v1/stock/summary').set(bearer(fresh.token)).expect(200);
    expect(s.body).toEqual({ variants: 2, units: 10, reserved: 0, valueCents: 249900, low: 0, out: 1 });
  });

  it('outra loja não vê pedidos nem clientes; sem login, 401', async () => {
    const other = await signup(t, 'outra');
    const mine = await t.http().get('/v1/orders?limit=1').set(bearer(token)).expect(200);
    const order = mine.body.items[0];
    await t.http().get(`/v1/orders/${order.id}`).set(bearer(other.token)).expect(404);
    await t.http().post(`/v1/orders/${order.id}/status`).set(bearer(other.token)).send({ status: 'canceled' }).expect(404);
    await t.http().get(`/v1/customers/${order.customer.id}`).set(bearer(other.token)).expect(404);
    expect((await t.http().get('/v1/orders').set(bearer(other.token)).expect(200)).body.total).toBe(0);
    expect((await t.http().get('/v1/customers').set(bearer(other.token)).expect(200)).body.total).toBe(0);
    await t.http().get('/v1/orders').expect(401);
  });
});
