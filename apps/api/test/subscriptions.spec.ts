import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type MailMessage, Mailer } from '../src/mail/mailer.js';
import {
  type AccountStatus,
  GatewayError,
  type NewSubscription,
  PaymentGateway,
  type SubscriptionCharge,
} from '../src/payments/payment-gateway.js';
import { type Parcel, ShippingProvider } from '../src/shipping/shipping.js';
import { SubscriptionsService } from '../src/subscriptions/subscriptions.js';
import { bearer, createProduct, signup, startTestApp, type TestApp } from './helpers.js';

const WEBHOOK_TOKEN = 'token-de-teste-do-webhook-com-mais-de-32-caracteres';
const WALLET = 'carteira-da-opta';
const approved: AccountStatus = { commercialInfo: 'APPROVED', bankAccountInfo: 'APPROVED', documentation: 'APPROVED', general: 'APPROVED' };

/** Asaas falso: assinaturas e cobranças mensais em memória. */
class FakeGateway extends PaymentGateway {
  subs = new Map<string, { input: NewSubscription; active: boolean; charges: SubscriptionCharge[] }>();
  /** Recusa o próximo cartão. */
  refuse = false;
  enabled = () => true;
  sandbox = () => true;
  createAccount = vi.fn(async () => ({ accountId: 'acc_1', walletId: 'wallet_loja', apiKey: 'chave-da-loja' }));
  accountStatus = vi.fn(async () => approved);
  approveSandboxAccount = vi.fn(async () => approved);
  ensurePixKey = vi.fn(async () => {});
  createCharge = vi.fn();
  chargeStatus = vi.fn();
  cancelCharge = vi.fn();
  createSubscription = vi.fn(async (_apiKey: string, input: NewSubscription) => {
    if (this.refuse) {
      this.refuse = false;
      throw new GatewayError('Transação não autorizada. Verifique os dados do cartão.', 400);
    }
    const id = `sub_${this.subs.size + 1}`;
    // Primeira cobrança para hoje, paga na hora.
    this.subs.set(id, {
      input,
      active: true,
      charges: [{ id: `${id}_pay_1`, status: 'paid', dueDate: input.nextDueDate, valueCents: input.valueCents, paidAt: new Date() }],
    });
    return { id, card: { brand: 'VISA', last4: input.card.number.slice(-4) } };
  });
  subscriptionCharges = vi.fn(async (_apiKey: string, id: string) => this.subs.get(id)?.charges ?? []);
  subscriptionInfo = vi.fn(async (_apiKey: string, id: string) => {
    const s = this.subs.get(id);
    return { active: !!s?.active, nextDueDate: s?.active ? '2027-01-18' : null };
  });
  cancelSubscription = vi.fn(async (_apiKey: string, id: string) => {
    const s = this.subs.get(id);
    if (!s) return;
    s.active = false;
    s.charges = s.charges.filter((c) => c.status === 'paid');
  });
}

class FakeShipping extends ShippingProvider {
  enabled = () => true;
  quote = vi.fn(async (_from: string, to: string, _parcels: Parcel[], serviceId?: string) => {
    if (to === '99999999') return [];
    const all = [
      { id: '1', carrier: 'Correios', service: 'PAC', priceCents: 1800, deadlineDays: 6 },
      { id: '2', carrier: 'Correios', service: 'SEDEX', priceCents: 3200, deadlineDays: 2 },
    ];
    return serviceId ? all.filter((o) => o.id === serviceId) : all;
  });
}

class FakeMailer extends Mailer {
  sent: MailMessage[] = [];
  send = vi.fn(async (m: MailMessage) => {
    this.sent.push(m);
  });
}

const storeData = {
  document: '11.222.333/0001-81',
  email: 'loja@clube.com',
  whatsapp: '(11) 98888-7777',
  address: { zip: '01310-100', street: 'Avenida Paulista', number: '1000', district: 'Bela Vista', city: 'São Paulo', state: 'SP' },
};

const card = { holderName: 'MARIA SOUZA', number: '4111 1111 1111 1111', expiry: '12/30', ccv: '123' };

describe('assinatura mensal de produto', () => {
  let t: TestApp;
  const gateway = new FakeGateway();
  const mailer = new FakeMailer();
  let owner: Awaited<ReturnType<typeof signup>>;
  let slug: string;
  let box: Awaited<ReturnType<typeof createProduct>>;
  let normal: Awaited<ReturnType<typeof createProduct>>;
  let session: string;
  let subId: string;

  beforeAll(async () => {
    t = await startTestApp({ ASAAS_WEBHOOK_TOKEN: WEBHOOK_TOKEN, ASAAS_PLATFORM_WALLET_ID: WALLET }, [
      { provide: PaymentGateway, useValue: gateway },
      { provide: ShippingProvider, useValue: new FakeShipping() },
      { provide: Mailer, useValue: mailer },
    ]);
    owner = await signup(t, 'clube');
    slug = (await t.http().get('/v1/store').set(bearer(owner.token)).expect(200)).body.slug;
    box = await createProduct(t, owner.token, { name: 'Caixa de acessórios', subscription: true, options: [], variants: [{ priceCents: 8990, stock: 3 }] });
    normal = await createProduct(t, owner.token, { name: 'Óculos avulso', options: [], variants: [{ priceCents: 10000, stock: 5 }] });
    await t.http().patch('/v1/store').set(bearer(owner.token)).send(storeData).expect(200);
    await t.http().post('/v1/store/payments').set(bearer(owner.token)).send({ incomeCents: 500000, companyType: 'MEI' }).expect(201);
    await t.http().post('/v1/store/payments/sandbox-approve').set(bearer(owner.token)).expect(200);
    session = (
      await t
        .http()
        .post(`/v1/public/storefront/${slug}/account/signup`)
        .send({ name: 'Maria Souza', email: 'maria@exemplo.com', password: 'senha-da-maria', acceptTerms: true })
        .expect(201)
    ).body.token;
  });
  afterAll(async () => {
    await t?.close();
  });

  const api = (path: string) => `/v1/public/storefront/${slug}${path}`;
  const subscribeBody = () => ({
    variantId: box.variants[0]!.id,
    customer: { name: 'Maria Souza', phone: '(21) 99999-1234', document: '529.982.247-25' },
    address: { zip: '20040-020', street: 'Rua da Assembleia', number: '10', complement: '', district: 'Centro', city: 'Rio de Janeiro', state: 'RJ' },
    shippingServiceId: '1',
    card,
    acceptRecurring: true,
  });
  const subscribe = (body: object, status = 201, as = session) => t.http().post(api('/subscriptions')).set('x-customer-session', as).send(body).expect(status);

  it('marca o produto como assinatura e o tira da sacola', async () => {
    const detail = await t.http().get(`/v1/products/${box.id}`).set(bearer(owner.token)).expect(200);
    expect(detail.body.subscription).toBe(true);
    const page = await t.http().get(api(`/products/${detail.body.slug}`)).expect(200);
    expect(page.body.product.subscription).toBe(true);
    // Não dá para fechar compra comum com ele.
    const quote = await t.http().post(api('/shipping')).send({ zip: '20040020', items: [{ variantId: box.variants[0]!.id, quantity: 1 }] }).expect(422);
    expect(quote.body.message).toMatch(/assinatura/i);
  });

  it('cota o frete só para produto de assinatura', async () => {
    const res = await t.http().post(api('/subscriptions/shipping')).send({ variantId: box.variants[0]!.id, zip: '20040-020' }).expect(200);
    expect(res.body.options.map((o: { service: string }) => o.service)).toEqual(['PAC', 'SEDEX']);
    await t.http().post(api('/subscriptions/shipping')).send({ variantId: normal.variants[0]!.id, zip: '20040-020' }).expect(422);
  });

  it('exige login, aceite da cobrança mensal e cartão válido', async () => {
    await subscribe(subscribeBody(), 401, 'sessao-que-nao-existe-1234567890');
    const noTerms = await subscribe({ ...subscribeBody(), acceptRecurring: false }, 422);
    expect(noTerms.body.fields).toHaveProperty('acceptRecurring');
    const badCard = await subscribe({ ...subscribeBody(), card: { ...card, number: '4111 1111 1111 1112', expiry: '13/30' } }, 422);
    expect(Object.keys(badCard.body.fields)).toEqual(expect.arrayContaining(['card.number', 'card.expiry']));
    // As mensagens de erro nunca repetem o número digitado.
    expect(JSON.stringify(badCard.body)).not.toContain('4111');
  });

  it('cartão recusado no gateway não deixa assinatura para trás', async () => {
    gateway.refuse = true;
    const res = await subscribe(subscribeBody(), 400);
    expect(res.body.message).toMatch(/não autorizada/);
    const list = await t.http().get('/v1/subscriptions').set(bearer(owner.token)).expect(200);
    expect(list.body.total).toBe(0);
  });

  it('assina com o frete fixado na mensalidade e já gera o pedido pago do primeiro mês', async () => {
    const res = await subscribe(subscribeBody());
    subId = res.body.id;
    expect(res.body).toMatchObject({ status: 'active', priceCents: 8990, shippingCents: 1800, totalCents: 10790, cyclesPaid: 1, card: { brand: 'VISA', last4: '1111' } });

    const sent = gateway.createSubscription.mock.calls.at(-1)![1];
    expect(sent).toMatchObject({ valueCents: 10790, reference: expect.stringMatching(/:sub:/), split: { walletId: WALLET, cents: 216 } });
    expect(sent.remoteIp).toBeTruthy();

    // O pedido do mês entra no quadro, pago, marcado como assinatura e com a baixa no estoque.
    const orders = await t.http().get('/v1/orders?status=to_ship').set(bearer(owner.token)).expect(200);
    expect(orders.body.items).toHaveLength(1);
    expect(orders.body.items[0]).toMatchObject({ status: 'paid', totalCents: 10790, subscription: { id: subId, cycle: 1 } });
    const variant = (await t.http().get(`/v1/products/${box.id}`).set(bearer(owner.token))).body.variants[0];
    expect(variant.stock).toBe(2);

    // Não deixa assinar o mesmo produto duas vezes.
    const again = await subscribe(subscribeBody(), 409);
    expect(again.body.code).toBe('ALREADY_SUBSCRIBED');
  });

  it('não grava nada do cartão além da bandeira e dos 4 últimos números', async () => {
    const raw = await t.app.get<Connection>(getConnectionToken()).collection('subscriptions').findOne({});
    const json = JSON.stringify(raw);
    expect(json).not.toContain('4111111111111111');
    expect(json).not.toContain('"123"');
    expect(json).not.toMatch(/ccv|expiry/i);
  });

  it('cada mês pago vira um pedido (uma vez só, mesmo com aviso repetido)', async () => {
    const gsub = gateway.subs.get('sub_1')!;
    gsub.charges.push({ id: 'sub_1_pay_2', status: 'paid', dueDate: '2027-01-18', valueCents: 10790, paidAt: new Date() });
    const hook = { event: 'PAYMENT_CONFIRMED', payment: { id: 'sub_1_pay_2', subscription: 'sub_1', externalReference: null } };
    await t.http().post('/v1/public/asaas/webhook').set('asaas-access-token', WEBHOOK_TOKEN).send(hook).expect(200);
    await t.http().post('/v1/public/asaas/webhook').set('asaas-access-token', WEBHOOK_TOKEN).send(hook).expect(200);

    const detail = await t.http().get(`/v1/subscriptions/${subId}`).set(bearer(owner.token)).expect(200);
    expect(detail.body.cycles.map((c: { cycle: number }) => c.cycle)).toEqual([2, 1]);
    expect(detail.body.cyclesPaid).toBe(2);
    const orders = await t.http().get('/v1/orders?status=to_ship').set(bearer(owner.token)).expect(200);
    expect(orders.body.items).toHaveLength(2);
  });

  it('cobrança recusada deixa a assinatura em atraso, com aviso no painel', async () => {
    const gsub = gateway.subs.get('sub_1')!;
    gsub.charges.push({ id: 'sub_1_pay_3', status: 'failed', dueDate: '2027-02-18', valueCents: 10790, paidAt: null });
    await t.app.get(SubscriptionsService).sync(owner.storeId, subId, { force: true });
    const detail = await t.http().get(`/v1/subscriptions/${subId}`).set(bearer(owner.token)).expect(200);
    expect(detail.body.status).toBe('past_due');
    const notices = await t.http().get('/v1/notifications').set(bearer(owner.token)).expect(200);
    expect(notices.body.items.map((n: { id: string }) => n.id)).toContain('subs-past-due:1');
    gsub.charges.pop();
  });

  it('a cliente vê e cancela pelo site: para de cobrar e a loja é avisada no painel e por e-mail', async () => {
    const mine = await t.http().get(api('/account/subscriptions')).set('x-customer-session', session).expect(200);
    expect(mine.body.items).toHaveLength(1);

    // Com assinatura ativa, a conta não pode ser excluída.
    const del = await t.http().delete(api('/account/me')).set('x-customer-session', session);
    expect(del.status).toBe(409);

    const res = await t.http().post(api(`/account/subscriptions/${subId}/cancel`)).set('x-customer-session', session).expect(200);
    expect(res.body).toMatchObject({ status: 'canceled', nextChargeDate: null });
    expect(gateway.cancelSubscription).toHaveBeenCalledWith('chave-da-loja', 'sub_1');

    await t.app.get(SubscriptionsService).lastDelivery;
    const mail = mailer.sent.at(-1)!;
    expect(mail.to).toEqual(['loja@clube.com']);
    expect(mail.subject).toContain('Assinatura cancelada');
    expect(mail.text).toContain('Maria Souza');

    const notices = await t.http().get('/v1/notifications').set(bearer(owner.token)).expect(200);
    const notice = notices.body.items.find((n: { id: string }) => n.id.startsWith('subs-canceled:'));
    expect(notice).toMatchObject({ href: '/assinaturas?status=canceled' });

    // Os pedidos já pagos continuam para envio.
    const orders = await t.http().get('/v1/orders?status=to_ship').set(bearer(owner.token)).expect(200);
    expect(orders.body.items).toHaveLength(2);
    // Cancelar de novo não muda nada.
    await t.http().post(api(`/account/subscriptions/${subId}/cancel`)).set('x-customer-session', session).expect(200);
  });

  it('a loja também cancela pelo painel, e outra cliente não mexe na assinatura alheia', async () => {
    const res = await subscribe(subscribeBody());
    const other = (
      await t
        .http()
        .post(api('/account/signup'))
        .send({ name: 'Ana Lima', email: 'ana@exemplo.com', password: 'senha-da-ana-123', acceptTerms: true })
        .expect(201)
    ).body.token;
    await t.http().post(api(`/account/subscriptions/${res.body.id}/cancel`)).set('x-customer-session', other).expect(404);

    const done = await t.http().post(`/v1/subscriptions/${res.body.id}/cancel`).set(bearer(owner.token)).send({ reason: 'Pedido da cliente por WhatsApp.' }).expect(200);
    expect(done.body).toMatchObject({ status: 'canceled', canceledBy: 'store', cancelReason: 'Pedido da cliente por WhatsApp.' });
    const summary = await t.http().get('/v1/subscriptions/summary').set(bearer(owner.token)).expect(200);
    expect(summary.body).toMatchObject({ active: 0, canceled: 2, monthlyCents: 0 });
  });

  it('outra loja não vê as assinaturas', async () => {
    const stranger = await signup(t, 'outra');
    const list = await t.http().get('/v1/subscriptions').set(bearer(stranger.token)).expect(200);
    expect(list.body.total).toBe(0);
    await t.http().get(`/v1/subscriptions/${subId}`).set(bearer(stranger.token)).expect(404);
  });
});
