import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { currentMonth, FinanceService, monthRange, shiftMonth } from '../src/finance/finance.js';
import { type CreateOrderInput, OrdersService } from '../src/orders/orders.service.js';
import { bearer, createProduct, signup, startTestApp, type TestApp } from './helpers.js';

const address = { zip: '01310100', street: 'Avenida Paulista', number: '1000', district: 'Bela Vista', city: 'São Paulo', state: 'SP' };

let n = 0;
/** `qty` unidades de R$ 100,00 com frete de R$ 15,00. */
const input = (variantId: string, qty: number, method: 'pix' | 'card' = 'pix'): CreateOrderInput => ({
  customer: { name: 'Cliente Teste', email: `fin${++n}@exemplo.com` },
  address,
  items: [{ variantId, quantity: qty }],
  shippingCents: 1500,
  payment: method === 'card' ? { method, installments: 3 } : { method },
});

describe('meses no fuso de São Paulo', () => {
  it('calcula o mês corrente, o anterior e os limites', () => {
    // 1º de março às 01h UTC ainda é 28 de fevereiro em São Paulo.
    expect(currentMonth(new Date('2026-03-01T01:00:00Z'))).toBe('2026-02');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(monthRange('2026-02').from.toISOString()).toBe('2026-02-01T03:00:00.000Z');
    expect(monthRange('2026-02').to.toISOString()).toBe('2026-03-01T03:00:00.000Z');
  });
});

describe('financeiro', () => {
  let t: TestApp;
  let orders: OrdersService;
  let token: string;
  let storeId: string;
  let variantId: string;

  const get = (url: string, status = 200) => t.http().get(`/v1${url}`).set(bearer(token)).expect(status);

  beforeAll(async () => {
    t = await startTestApp();
    orders = t.app.get(OrdersService);
    ({ token, storeId } = await signup(t));
    const p = await createProduct(t, token, {
      options: [{ name: 'Cor', values: ['Preto'] }],
      variants: [{ options: { Cor: 'Preto' }, priceCents: 10000, stock: 100 }],
    });
    variantId = p.variants[0]!.id;

    const sell = async (at: string, qty: number, method: 'pix' | 'card' = 'pix') => {
      const o = await orders.create(storeId, input(variantId, qty, method), { at: new Date(at) });
      await orders.markPaid(storeId, o.id, { at: new Date(at) });
      return o;
    };
    // Março de 2026: duas vendas (Pix e cartão), uma cancelada e uma aguardando.
    await sell('2026-03-02T15:00:00-03:00', 1);
    await sell('2026-03-10T23:30:00-03:00', 2, 'card');
    const canceled = await sell('2026-03-11T10:00:00-03:00', 1);
    await orders.changeStatus(storeId, canceled.id, { status: 'canceled', note: '' });
    await orders.create(storeId, input(variantId, 1), { at: new Date('2026-03-20T10:00:00-03:00') });
    // Fevereiro: uma venda, para a comparação.
    await sell('2026-02-27T12:00:00-03:00', 1);
    // 1º de abril às 01h UTC ainda é 31 de março em São Paulo: conta em março.
    await sell('2026-04-01T01:00:00Z', 1);
  });
  afterAll(async () => {
    await t?.close();
  });

  it('resume o mês, compara com o anterior e monta as séries', async () => {
    const { body } = await get('/finance?month=2026-03');
    expect(body.month).toBe('2026-03');
    // 11.500 + 21.500 + 11.500 (a de 31/03 à noite em SP)
    expect(body.current).toMatchObject({
      orders: 3,
      grossCents: 44500,
      productsCents: 40000,
      shippingCents: 4500,
      items: 4,
      customers: 3,
      pix: { orders: 2, cents: 23000 },
      card: { orders: 1, cents: 21500 },
      canceled: { orders: 1, cents: 11500 },
      pending: { orders: 1, cents: 11500 },
    });
    expect(body.current.netCents).toBe(44500 - body.current.platformFeeCents);
    expect(body.current.avgTicketCents).toBe(Math.round(44500 / 3));
    expect(body.previous).toMatchObject({ orders: 1, grossCents: 11500 });

    expect(body.days).toHaveLength(31);
    expect(body.days[9]).toMatchObject({ date: '2026-03-10', orders: 1, cents: 21500, cardCents: 21500 });
    expect(body.days[30]).toMatchObject({ date: '2026-03-31', orders: 1, cents: 11500 });

    expect(body.previousDays).toHaveLength(28);
    expect(body.previousDays[26]).toBe(11500);
    expect(body.year).toHaveLength(12);
    expect(body.year.at(-1)).toMatchObject({ month: '2026-03', orders: 3, cents: 44500 });
    expect(body.year.at(-2)).toMatchObject({ month: '2026-02', orders: 1 });

    expect(body.week).toHaveLength(7);
    expect(body.topProducts[0]).toMatchObject({ quantity: 4, cents: 40000 });
    expect(body.installments).toEqual([{ installments: 3, orders: 1, cents: 21500 }]);
    expect(body.firstMonth).toBe('2026-02');
    expect(body.partial).toBe(false);
  });

  it('no mês em andamento, compara com os mesmos dias do mês anterior', async () => {
    const finance = t.app.get(FinanceService);
    const midMonth = await finance.overview(storeId, { month: '2026-03' }, new Date('2026-03-28T12:00:00-03:00'));
    expect(midMonth.partial).toBe(true);
    // Fevereiro até o dia 28 ao meio-dia: pega a venda de 27/02.
    expect(midMonth.previous.orders).toBe(1);
    const early = await finance.overview(storeId, { month: '2026-03' }, new Date('2026-03-05T12:00:00-03:00'));
    expect(early.previous.orders).toBe(0);
    expect(early.days.filter((d) => !d.future)).toHaveLength(5);
  });

  it('lista as vendas do mês com filtros', async () => {
    const sold = await get('/finance/sales?month=2026-03');
    expect(sold.body.total).toBe(3);
    expect(sold.body.items[0]).toMatchObject({ totalCents: 11500, status: 'paid' });
    expect(sold.body.items[0].netCents).toBe(11500 - sold.body.items[0].platformFeeCents);

    const highest = await get('/finance/sales?month=2026-03&sort=highest');
    expect(highest.body.items[0]).toMatchObject({ totalCents: 21500, method: 'card', installments: 3, items: 2 });

    expect((await get('/finance/sales?month=2026-03&method=card')).body.total).toBe(1);
    expect((await get('/finance/sales?month=2026-03&status=canceled')).body.total).toBe(1);
    expect((await get('/finance/sales?month=2026-03&status=pending')).body.total).toBe(1);
    expect((await get('/finance/sales?month=2026-03&limit=1&page=2')).body.items).toHaveLength(1);
    expect((await get('/finance/sales?month=2026-03&limit=1&all=true')).body.items).toHaveLength(3);

    await get('/finance?month=2026-13', 422);
  });
});
