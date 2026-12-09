import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CreateOrderInput, OrdersService } from '../src/orders/orders.service.js';
import { bearer, createProduct, signup, startTestApp, type TestApp } from './helpers.js';

const address = { zip: '01310100', street: 'Avenida Paulista', number: '1000', district: 'Bela Vista', city: 'São Paulo', state: 'SP' };

let n = 0;
/** 1 unidade de R$ 200,00 com frete de R$ 20,00. */
const orderInput = (variantId: string, couponCode?: string): CreateOrderInput => ({
  customer: { name: 'Cliente Teste', email: `cliente${++n}@exemplo.com` },
  address,
  items: [{ variantId, quantity: 1 }],
  shippingCents: 2000,
  payment: { method: 'pix' },
  couponCode,
});

describe('parceiros', () => {
  let t: TestApp;
  let orders: OrdersService;
  let token: string;
  let storeId: string;
  let variantId: string;

  const api = () => ({
    get: (url: string, status = 200) => t.http().get(`/v1${url}`).set(bearer(token)).expect(status),
    post: (url: string, body: object, status = 201) => t.http().post(`/v1${url}`).set(bearer(token)).send(body).expect(status),
    patch: (url: string, body: object, status = 200) => t.http().patch(`/v1${url}`).set(bearer(token)).send(body).expect(status),
    del: (url: string, status = 204) => t.http().delete(`/v1${url}`).set(bearer(token)).expect(status),
  });

  beforeAll(async () => {
    t = await startTestApp();
    orders = t.app.get(OrdersService);
    ({ token, storeId } = await signup(t));
    const p = await createProduct(t, token, {
      options: [{ name: 'Cor', values: ['Preto'] }],
      variants: [{ options: { Cor: 'Preto' }, priceCents: 20000, stock: 100 }],
    });
    variantId = p.variants[0]!.id;
  });
  afterAll(async () => {
    await t?.close();
  });

  it('cadastra, valida, edita e exclui parceiros', async () => {
    const res = await api().post('/partners', {
      name: 'Ótica Visão Clara',
      kind: 'store',
      document: '12.345.678/0001-90',
      phone: '(11) 3333-4444',
      commissionBps: 800,
      pixKey: 'financeiro@visaoclara.com.br',
    });
    expect(res.body).toMatchObject({ name: 'Ótica Visão Clara', document: '12345678000190', phone: '1133334444', commissionBps: 800, balanceCents: 0 });

    await api().post('/partners', { name: 'X' }, 422);
    await api().post('/partners', { name: 'Doc errado', document: '123' }, 422);
    await api().post('/partners', { name: 'Comissão alta', commissionBps: 6000 }, 422);

    const edited = await api().patch(`/partners/${res.body.id}`, { contactName: 'Paula', active: false });
    expect(edited.body).toMatchObject({ contactName: 'Paula', active: false });

    const temp = await api().post('/partners', { name: 'Sem histórico', kind: 'creator' });
    await api().del(`/partners/${temp.body.id}`);
    await api().get(`/partners/${temp.body.id}`, 404);
  });

  it('a venda com cupom do parceiro gera comissão, e o extrato fecha com os repasses', async () => {
    const partner = (await api().post('/partners', { name: '@lari.oculos', kind: 'creator', commissionBps: 1000 })).body;
    const coupon = (await api().post('/coupons', { code: 'LARI10', type: 'percent', value: 10, partnerId: partner.id })).body;
    expect(coupon.partner).toEqual({ id: partner.id, name: '@lari.oculos' });

    // R$ 200 - 10% = R$ 180 em produtos: comissão de 10% = R$ 18,00.
    const a = await orders.create(storeId, orderInput(variantId, 'LARI10'));
    const b = await orders.create(storeId, orderInput(variantId, 'LARI10'));
    const c = await orders.create(storeId, orderInput(variantId, 'LARI10'));
    await orders.create(storeId, orderInput(variantId)); // sem cupom: não é do parceiro
    await orders.markPaid(storeId, a.id);
    await orders.markPaid(storeId, b.id);
    await orders.changeStatus(storeId, b.id, { status: 'canceled', note: 'Cliente desistiu' });
    // c fica aguardando pagamento: aparece no extrato, mas não conta.

    // Mudar a comissão depois não mexe nas vendas já feitas.
    await api().patch(`/partners/${partner.id}`, { commissionBps: 2000 });

    const detail = await api().get(`/partners/${partner.id}`);
    expect(detail.body).toMatchObject({
      stats: { orders: 1, revenueCents: 18000 + 2000, commissionCents: 1800 },
      paidCents: 0,
      balanceCents: 1800,
      coupons: [{ code: 'LARI10', state: 'active', usedCount: 2 }],
    });

    await api().post(`/partners/${partner.id}/payouts`, { amountCents: 5000 }, 422);
    const paid = await api().post(`/partners/${partner.id}/payouts`, { amountCents: 1000, note: 'Pix 1ª quinzena' });
    expect(paid.body).toMatchObject({ paidCents: 1000, balanceCents: 800 });

    const st = await api().get(`/partners/${partner.id}/statement`);
    expect(st.body.balanceCents).toBe(800);
    expect(st.body.entries).toHaveLength(4);
    const [newest] = st.body.entries;
    expect(newest).toMatchObject({ kind: 'payout', amountCents: 1000, note: 'Pix 1ª quinzena', balanceCents: 800 });
    const sale = (id: string) => st.body.entries.find((e: { id: string }) => e.id === id);
    expect(sale(a.id)).toMatchObject({ kind: 'sale', counts: true, amountCents: 1800, order: { number: a.number, couponCode: 'LARI10' } });
    expect(sale(b.id)).toMatchObject({ counts: false, order: { status: 'canceled' } });
    expect(sale(c.id)).toMatchObject({ counts: false, order: { status: 'pending' } });

    const list = await api().get('/partners');
    const row = list.body.items.find((p: { id: string }) => p.id === partner.id);
    expect(row).toMatchObject({ coupons: ['LARI10'], balanceCents: 800 });
    expect(list.body.summary).toMatchObject({ orders: 1, paidCents: 1000, balanceCents: 800 });

    // Repasse lançado errado pode ser desfeito.
    await api().del(`/partners/${partner.id}/payouts/${newest.id}`);
    expect((await api().get(`/partners/${partner.id}`)).body.balanceCents).toBe(1800);

    // Com histórico, não exclui: encerra.
    await api().del(`/partners/${partner.id}`, 409);
  });

  it('cupom só aceita parceiro da própria loja', async () => {
    const other = await signup(t, 'outra');
    const theirs = await t.http().post('/v1/partners').set(bearer(other.token)).send({ name: 'Parceiro de outra loja' }).expect(201);
    await api().post('/coupons', { code: 'INVASOR', type: 'percent', value: 5, partnerId: theirs.body.id }, 422);
    await api().get(`/partners/${theirs.body.id}`, 404);
    await api().get(`/partners/${theirs.body.id}/statement`, 404);
    const mine = await api().get('/partners');
    expect(mine.body.items.some((p: { id: string }) => p.id === theirs.body.id)).toBe(false);
  });
});
