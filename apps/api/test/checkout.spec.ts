import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckoutService } from '../src/checkout/checkout.js';
import { GaCollector } from '../src/marketing/marketing.js';
import {
  type AccountStatus,
  type ChargeStatus,
  GatewayError,
  type NewCharge,
  PaymentGateway,
} from '../src/payments/payment-gateway.js';
import { type Parcel, ShippingProvider } from '../src/shipping/shipping.js';
import { bearer, createProduct, signup, startTestApp, type TestApp } from './helpers.js';

const WEBHOOK_TOKEN = 'token-de-teste-do-webhook-com-mais-de-32-caracteres';
const WALLET = 'carteira-da-opta';
const approved: AccountStatus = { commercialInfo: 'APPROVED', bankAccountInfo: 'APPROVED', documentation: 'APPROVED', general: 'APPROVED' };

/** Asaas falso: conta já aprovada e cobranças em memória. */
class FakeGateway extends PaymentGateway {
  charges: (NewCharge & { id: string; apiKey: string })[] = [];
  status: ChargeStatus = 'pending';
  fail: GatewayError | null = null;
  enabled = () => true;
  sandbox = () => true;
  createAccount = vi.fn(async () => ({ accountId: 'acc_1', walletId: 'wallet_loja', apiKey: 'chave-da-loja' }));
  accountStatus = vi.fn(async () => approved);
  approveSandboxAccount = vi.fn(async () => approved);
  ensurePixKey = vi.fn(async () => {});
  createCharge = vi.fn(async (apiKey: string, input: NewCharge) => {
    if (this.fail) throw this.fail;
    const id = `pay_${this.charges.length + 1}`;
    this.charges.push({ ...input, id, apiKey });
    return {
      id,
      invoiceUrl: `https://sandbox.asaas.com/i/${id}`,
      ...(input.method === 'pix' && { pix: { payload: `000201pix${id}`, image: 'iVBORw0KGgo=', expiresAt: null } }),
    };
  });
  chargeStatus = vi.fn(async () => this.status);
  cancelCharge = vi.fn(async () => {});
  createSubscription = vi.fn();
  subscriptionCharges = vi.fn();
  subscriptionInfo = vi.fn();
  cancelSubscription = vi.fn();
}

/** Melhor Envio falso: duas opções, preço pelo peso total. */
class FakeShipping extends ShippingProvider {
  calls: { from: string; to: string; parcels: Parcel[]; serviceId?: string }[] = [];
  enabled = () => true;
  quote = vi.fn(async (from: string, to: string, parcels: Parcel[], serviceId?: string) => {
    this.calls.push({ from, to, parcels, serviceId });
    if (to === '99999999') return [];
    const grams = parcels.reduce((s, p) => s + p.weightGrams * p.quantity, 0);
    const all = [
      { id: '1', carrier: 'Correios', service: 'PAC', priceCents: 1500 + grams, deadlineDays: 6 },
      { id: '2', carrier: 'Correios', service: 'SEDEX', priceCents: 3000 + grams, deadlineDays: 2 },
    ];
    return serviceId ? all.filter((o) => o.id === serviceId) : all;
  });
}

const storeData = {
  document: '11.222.333/0001-81',
  email: 'loja@exemplo.com',
  whatsapp: '(11) 98888-7777',
  address: { zip: '01310-100', street: 'Avenida Paulista', number: '1000', district: 'Bela Vista', city: 'São Paulo', state: 'SP' },
};

const buyer = {
  customer: { name: 'Maria Souza', email: 'Maria@Exemplo.com', phone: '(21) 99999-1234', document: '529.982.247-25' },
  address: { zip: '20040-020', street: 'Rua da Assembleia', number: '10', complement: 'Sala 2', district: 'Centro', city: 'Rio de Janeiro', state: 'RJ' },
};

/** Google Analytics falso: guarda o que seria enviado. */
class FakeGa extends GaCollector {
  sent: { id: string; secret: string; body: any }[] = [];
  send = vi.fn(async (id: string, secret: string, body: unknown) => {
    this.sent.push({ id, secret, body });
  });
}

describe('checkout da loja', () => {
  let t: TestApp;
  const ga = new FakeGa();
  const gateway = new FakeGateway();
  const shipping = new FakeShipping();
  let owner: Awaited<ReturnType<typeof signup>>;
  let slug: string;
  let product: Awaited<ReturnType<typeof createProduct>>;
  let dourado: string;
  /** Sessão da cliente na loja (só quem tem conta finaliza a compra). */
  let session: string;

  beforeAll(async () => {
    t = await startTestApp({ ASAAS_WEBHOOK_TOKEN: WEBHOOK_TOKEN, ASAAS_PLATFORM_WALLET_ID: WALLET }, [
      { provide: PaymentGateway, useValue: gateway },
      { provide: ShippingProvider, useValue: shipping },
      { provide: GaCollector, useValue: ga },
    ]);
    owner = await signup(t, 'vende');
    const me = await t.http().get('/v1/store').set(bearer(owner.token)).expect(200);
    slug = me.body.slug;
    product = await createProduct(t, owner.token, {
      variants: [
        { options: { Armação: 'Dourado' }, priceCents: 10000, stock: 5, weightGrams: 450, dimensions: { lengthCm: 20, widthCm: 12, heightCm: 8 } },
        { options: { Armação: 'Prata' }, priceCents: 12000, stock: 5 },
      ],
    });
    dourado = product.variants[0]!.id;
    const acc = await t
      .http()
      .post(`/v1/public/storefront/${slug}/account/signup`)
      .send({ name: 'Maria Souza', email: 'maria@exemplo.com', password: 'senha-da-maria', acceptTerms: true })
      .expect(201);
    session = acc.body.token;
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(() => {
    gateway.status = 'pending';
    gateway.fail = null;
  });

  const api = (path: string) => `/v1/public/storefront/${slug}${path}`;
  const place = (body: object, status = 201, as = session) => t.http().post(api('/checkout')).set('x-customer-session', as).send(body).expect(status);
  const order = { ...buyer, items: [] as { variantId: string; quantity: number }[], shippingServiceId: '1', payment: { method: 'pix' } };
  const available = async () => {
    const res = await t.http().get(api(`/products/${(await t.http().get(`/v1/products/${product.id}`).set(bearer(owner.token))).body.slug}`)).expect(200);
    return res.body.product.variants[0].stock as number;
  };

  it('fica fechado enquanto a loja não recebe pagamentos', async () => {
    expect((await t.http().get(api('/checkout')).expect(200)).body).toEqual({ available: false });
    const res = await place({ ...order, items: [{ variantId: dourado, quantity: 1 }] }, 409);
    expect(res.body.code).toBe('CHECKOUT_UNAVAILABLE');
  });

  it('abre com a conta aprovada e cota o frete pelo peso cadastrado', async () => {
    await t.http().patch('/v1/store').set(bearer(owner.token)).send(storeData).expect(200);
    await t.http().post('/v1/store/payments').set(bearer(owner.token)).send({ incomeCents: 500000, companyType: 'MEI' }).expect(201);
    await t.http().post('/v1/store/payments/sandbox-approve').set(bearer(owner.token)).expect(200);
    expect((await t.http().get(api('/checkout')).expect(200)).body).toEqual({ available: true });

    const res = await t
      .http()
      .post(api('/shipping'))
      .send({ zip: '20040-020', items: [{ variantId: dourado, quantity: 2 }, { variantId: product.variants[1]!.id, quantity: 1 }] })
      .expect(200);
    expect(res.body.options.map((o: { service: string }) => o.service)).toEqual(['PAC', 'SEDEX']);
    const call = shipping.calls.at(-1)!;
    expect(call).toMatchObject({ from: '01310100', to: '20040020' });
    // A variação sem peso usa a caixa padrão.
    expect(call.parcels).toEqual([
      { id: dourado, weightGrams: 450, lengthCm: 20, widthCm: 12, heightCm: 8, unitValueCents: 10000, quantity: 2 },
      expect.objectContaining({ weightGrams: 300, lengthCm: 16, widthCm: 11, heightCm: 4, unitValueCents: 12000, quantity: 1 }),
    ]);
  });

  it('recusa CEP sem entrega e dados inválidos do cliente', async () => {
    const none = await t.http().post(api('/shipping')).send({ zip: '99999-999', items: [{ variantId: dourado, quantity: 1 }] }).expect(422);
    expect(none.body.fields).toHaveProperty('zip');
    const bad = await place({ ...order, customer: { ...buyer.customer, document: '111.111.111-11', name: 'Maria' }, items: [{ variantId: dourado, quantity: 1 }] }, 422);
    expect(Object.keys(bad.body.fields)).toEqual(expect.arrayContaining(['customer.document', 'customer.name']));
  });

  it('exige a conta do cliente para fechar a compra', async () => {
    const res = await place({ ...order, items: [{ variantId: dourado, quantity: 1 }] }, 401, 'sessao-que-nao-existe-1234567890');
    expect(res.body.code).toBe('LOGIN_REQUIRED');
    await t.http().post(api('/checkout')).send({ ...order, items: [{ variantId: dourado, quantity: 1 }] }).expect(401);
  });

  it('fecha o pedido no Pix com frete recalculado, reserva e split da comissão', async () => {
    const before = await available();
    // O e-mail do formulário é ignorado: o pedido vai para o e-mail da conta.
    const res = await place({ ...order, customer: { ...buyer.customer, email: 'outro@exemplo.com' }, items: [{ variantId: dourado, quantity: 2 }] });
    expect(res.body).toMatchObject({ number: expect.any(Number), method: 'pix', token: expect.any(String) });

    const charge = gateway.charges.at(-1)!;
    // 2 x R$ 100 + PAC (1500 + 900 g)
    expect(charge).toMatchObject({
      apiKey: 'chave-da-loja',
      method: 'pix',
      valueCents: 22400,
      split: { walletId: WALLET, cents: 448 },
      reference: `${owner.storeId}:${res.body.id}`,
      customer: { name: 'Maria Souza', email: 'maria@exemplo.com', document: '52998224725', phone: '21999991234' },
    });
    expect(shipping.calls.at(-1)!.serviceId).toBe('1');
    // A chave Pix nasceu na aprovação da conta, e não é criada de novo a cada Pix.
    expect(gateway.ensurePixKey).toHaveBeenCalledTimes(1);
    expect(await available()).toBe(before - 2);

    const view = await t.http().get(api(`/orders/${res.body.id}?t=${res.body.token}`)).expect(200);
    expect(view.body).toMatchObject({
      status: 'pending',
      totalCents: 22400,
      shippingCents: 2400,
      shipping: { carrier: 'Correios', service: 'PAC', deadlineDays: 6 },
      payment: { method: 'pix', pix: { payload: '000201pixpay_' + gateway.charges.length } },
    });
    await t.http().get(api(`/orders/${res.body.id}?t=errado`)).expect(404);

    const dash = await t.http().get(`/v1/orders/${res.body.id}`).set(bearer(owner.token)).expect(200);
    expect(dash.body.shipping.address.recipient).toBe('Maria Souza');
  });

  it('marca como pago quando a página do pedido confere a cobrança', async () => {
    const before = await available();
    const res = await place({ ...order, items: [{ variantId: dourado, quantity: 1 }] });
    gateway.status = 'paid';
    const view = await t.http().get(api(`/orders/${res.body.id}?t=${res.body.token}`)).expect(200);
    expect(view.body.status).toBe('paid');
    expect(view.body.payment.pix).toBeNull();
    // Reservou 1 e baixou 1: o disponível cai só uma vez.
    expect(await available()).toBe(before - 1);
  });

  it('confere a cobrança quando chega o aviso do Asaas', async () => {
    const res = await place({ ...order, items: [{ variantId: dourado, quantity: 1 }], payment: { method: 'card' } });
    expect(res.body.invoiceUrl).toMatch(/^https:\/\/sandbox\.asaas\.com\/i\//);
    const chargeId = gateway.charges.at(-1)!.id;
    gateway.status = 'paid';
    const hook = { event: 'PAYMENT_CONFIRMED', payment: { id: chargeId, externalReference: `${owner.storeId}:${res.body.id}` } };
    await t.http().post('/v1/public/asaas/webhook').send(hook).expect(401);
    await t.http().post('/v1/public/asaas/webhook').set('asaas-access-token', WEBHOOK_TOKEN).send(hook).expect(200);
    // Aviso repetido não muda nada.
    await t.http().post('/v1/public/asaas/webhook').set('asaas-access-token', WEBHOOK_TOKEN).send(hook).expect(200);
    const dash = await t.http().get(`/v1/orders/${res.body.id}`).set(bearer(owner.token)).expect(200);
    expect(dash.body.status).toBe('paid');
  });

  it('cancela o pedido vencido, apaga a cobrança e devolve a reserva', async () => {
    const later = () => new Date(Date.now() + 2 * 60 * 60_000);
    // Pedidos pendentes dos testes anteriores vencem primeiro.
    await t.app.get(CheckoutService).sweep(later());
    const before = await available();
    const res = await place({ ...order, items: [{ variantId: dourado, quantity: 1 }] });
    expect(await available()).toBe(before - 1);
    expect(await t.app.get(CheckoutService).sweep(later())).toBe(1);
    expect(gateway.cancelCharge).toHaveBeenCalledWith('chave-da-loja', gateway.charges.at(-1)!.id);
    const view = await t.http().get(api(`/orders/${res.body.id}?t=${res.body.token}`)).expect(200);
    expect(view.body.status).toBe('canceled');
    expect(await available()).toBe(before);
  });

  it('cancela na hora se o Asaas recusar a cobrança, com a mensagem dele', async () => {
    const before = await available();
    gateway.fail = new GatewayError('O valor mínimo da cobrança é R$ 5,00.', 422);
    const res = await place({ ...order, items: [{ variantId: dourado, quantity: 1 }] }, 422);
    expect(res.body.message).toBe('O valor mínimo da cobrança é R$ 5,00.');
    expect(await available()).toBe(before);
    const list = await t.http().get('/v1/orders?status=canceled').set(bearer(owner.token)).expect(200);
    expect(list.body.items[0].status).toBe('canceled');
  });

  it('recusa forma de entrega que não existe mais para o CEP', async () => {
    const res = await place({ ...order, shippingServiceId: '77', items: [{ variantId: dourado, quantity: 1 }] }, 422);
    expect(res.body.fields).toHaveProperty('shippingServiceId');
  });

  it('configura o Google Analytics e o Pixel, sem devolver a chave secreta', async () => {
    const bad = await t.http().put('/v1/store/marketing').set(bearer(owner.token)).send({ ga4Id: 'UA-123', metaPixelId: 'abc' }).expect(422);
    expect(Object.keys(bad.body.fields)).toEqual(expect.arrayContaining(['ga4Id', 'metaPixelId']));
    const res = await t
      .http()
      .put('/v1/store/marketing')
      .set(bearer(owner.token))
      .send({ ga4Id: 'g-ab12cd34ef', ga4Secret: 'segredo-do-measurement', metaPixelId: '123456789012345' })
      .expect(200);
    expect(res.body).toEqual({ ga4Id: 'G-AB12CD34EF', ga4SecretSet: true, metaPixelId: '123456789012345' });
    // Salvar de novo sem a chave mantém a guardada.
    const again = await t.http().put('/v1/store/marketing').set(bearer(owner.token)).send({ metaPixelId: '' }).expect(200);
    expect(again.body).toEqual({ ga4Id: 'G-AB12CD34EF', ga4SecretSet: true, metaPixelId: null });
    const shell = await t.http().get(api('/shell')).expect(200);
    expect(shell.body.tracking).toEqual({ ga4Id: 'G-AB12CD34EF', metaPixelId: null, serverPurchase: true });
    expect(JSON.stringify(shell.body)).not.toContain('segredo');
  });

  it('manda a compra paga ao Google uma vez, só com o consentimento do cliente', async () => {
    const before = ga.sent.length;
    // Sem o identificador do visitante (não aceitou cookies): nada vai ao Google.
    const silent = await place({ ...order, items: [{ variantId: dourado, quantity: 1 }] });
    gateway.status = 'paid';
    await t.http().get(api(`/orders/${silent.body.id}?t=${silent.body.token}`)).expect(200);
    expect(ga.sent.length).toBe(before);

    gateway.status = 'pending';
    const res = await place({ ...order, items: [{ variantId: dourado, quantity: 2 }], analytics: { gaClientId: '1234567890.1700000000', gaSessionId: '1700000123' } });
    const chargeId = gateway.charges.at(-1)!.id;
    gateway.status = 'paid';
    const hook = { event: 'PAYMENT_RECEIVED', payment: { id: chargeId, externalReference: `${owner.storeId}:${res.body.id}` } };
    await t.http().post('/v1/public/asaas/webhook').set('asaas-access-token', WEBHOOK_TOKEN).send(hook).expect(200);
    await t.http().post('/v1/public/asaas/webhook').set('asaas-access-token', WEBHOOK_TOKEN).send(hook).expect(200);
    await t.http().get(api(`/orders/${res.body.id}?t=${res.body.token}`)).expect(200);
    expect(ga.sent.length).toBe(before + 1);
    const sent = ga.sent.at(-1)!;
    expect(sent).toMatchObject({ id: 'G-AB12CD34EF', secret: 'segredo-do-measurement' });
    expect(sent.body).toMatchObject({
      client_id: '1234567890.1700000000',
      events: [
        {
          name: 'purchase',
          params: {
            transaction_id: String(res.body.number),
            currency: 'BRL',
            value: 224,
            shipping: 24,
            session_id: '1700000123',
            items: [expect.objectContaining({ item_name: expect.any(String), item_variant: 'Dourado', price: 100, quantity: 2 })],
          },
        },
      ],
    });
  });

  it('identificador inválido do visitante é ignorado, sem travar a compra', async () => {
    gateway.status = 'pending';
    await place({ ...order, items: [{ variantId: product.variants[1]!.id, quantity: 1 }], analytics: { gaClientId: '<script>' } });
  });
});
