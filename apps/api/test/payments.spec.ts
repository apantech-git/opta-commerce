import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type AccountStatus, GatewayError, type NewAccount, PaymentGateway } from '../src/payments/payment-gateway.js';
import { bearer, signup, startTestApp, type TestApp } from './helpers.js';

const WEBHOOK_TOKEN = 'token-de-teste-do-webhook-com-mais-de-32-caracteres';
const pending: AccountStatus = { commercialInfo: 'APPROVED', bankAccountInfo: 'PENDING', documentation: 'PENDING', general: 'PENDING' };

/** Asaas falso: guarda o que recebeu e devolve uma chave por conta. */
class FakeGateway extends PaymentGateway {
  created: NewAccount[] = [];
  statusCalls: string[] = [];
  enabled = () => true;
  sandbox = () => true;
  createAccount = vi.fn(async (input: NewAccount) => {
    if (input.email === 'repetido@exemplo.com') throw new GatewayError('O email informado já está em uso.', 422);
    this.created.push(input);
    const n = this.created.length;
    return { accountId: `acc_${n}`, walletId: `wallet_${n}`, apiKey: `$aact_chave_secreta_${n}` };
  });
  accountStatus = vi.fn(async (apiKey: string) => {
    this.statusCalls.push(apiKey);
    return pending;
  });
  approveSandboxAccount = vi.fn(async () => ({ commercialInfo: 'APPROVED', bankAccountInfo: 'APPROVED', documentation: 'APPROVED', general: 'APPROVED' }) as AccountStatus);
  // Cobranças ficam nos testes do checkout.
  ensurePixKey = vi.fn(async () => {});
  createCharge = vi.fn();
  chargeStatus = vi.fn();
  cancelCharge = vi.fn();
  createSubscription = vi.fn();
  subscriptionCharges = vi.fn();
  subscriptionInfo = vi.fn();
  cancelSubscription = vi.fn();
}

const storeData = {
  document: '11.222.333/0001-81',
  email: 'financeiro@lojapaga.com.br',
  whatsapp: '(11) 98888-7777',
  address: { zip: '01310-100', street: 'Avenida Paulista', number: '1000', district: 'Bela Vista', city: 'São Paulo', state: 'SP' },
};

describe('pagamentos (conta de recebimento)', () => {
  let t: TestApp;
  const gateway = new FakeGateway();
  let owner: Awaited<ReturnType<typeof signup>>;

  beforeAll(async () => {
    t = await startTestApp({ ASAAS_WEBHOOK_TOKEN: WEBHOOK_TOKEN, PAYMENTS_SECRET: 'segredo-dos-pagamentos-de-teste-1234567890' }, [
      { provide: PaymentGateway, useValue: gateway },
    ]);
    owner = await signup(t, 'paga');
  });
  afterAll(async () => {
    await t?.close();
  });

  const view = () => t.http().get('/v1/store/payments').set(bearer(owner.token)).expect(200);
  const activate = (body: object, status = 201) => t.http().post('/v1/store/payments').set(bearer(owner.token)).send(body).expect(status);

  it('mostra o que falta nos dados da loja e recusa ativar sem eles', async () => {
    const res = await view();
    expect(res.body).toMatchObject({ available: true, sandbox: true, account: null });
    expect(res.body.missing).toEqual(['CNPJ ou CPF', 'E-mail de contato', 'WhatsApp (celular)', 'Endereço']);
    expect(res.body.missingFields).toEqual(['document', 'email', 'whatsapp', 'address']);
    const refused = await activate({ incomeCents: 500000, companyType: 'MEI' }, 422);
    expect(refused.body.message).toContain('Complete os dados da loja');
    expect(gateway.createAccount).not.toHaveBeenCalled();
  });

  it('pede o tipo de empresa para CNPJ', async () => {
    await t.http().patch('/v1/store').set(bearer(owner.token)).send(storeData).expect(200);
    const res = await activate({ incomeCents: 500000 }, 422);
    expect(res.body.fields).toHaveProperty('companyType');
  });

  it('ativa com os dados da loja, guarda a chave criptografada e não a devolve', async () => {
    const res = await activate({ incomeCents: 500000, companyType: 'LIMITED' });
    expect(gateway.created[0]).toMatchObject({
      document: '11222333000181',
      email: 'financeiro@lojapaga.com.br',
      mobilePhone: '11988887777',
      companyType: 'LIMITED',
      incomeCents: 500000,
      address: { zip: '01310100', number: '1000', district: 'Bela Vista' },
    });
    // Sem endereço HTTPS (ambiente de teste), a conta é criada sem avisos.
    expect(gateway.created[0]!.webhook).toBeUndefined();
    expect(res.body.account).toMatchObject({ ready: false, status: pending });
    // A situação foi consultada com a chave certa (descriptografada).
    expect(gateway.statusCalls).toEqual(['$aact_chave_secreta_1']);

    const all = JSON.stringify([res.body, (await view()).body, (await t.http().get('/v1/store').set(bearer(owner.token))).body]);
    expect(all).not.toContain('chave_secreta');
    expect(all).not.toContain('apiKey');

    const db = t.app.get<Connection>(getConnectionToken());
    const stored = await db.collection('stores').findOne({ slug: { $exists: true }, 'payments.accountId': 'acc_1' });
    expect(stored?.payments.apiKeySealed).toMatch(/^v1\./);
    expect(JSON.stringify(stored)).not.toContain('chave_secreta');
  });

  it('não abre uma segunda conta', async () => {
    await activate({ incomeCents: 500000, companyType: 'LIMITED' }, 409);
    expect(gateway.created).toHaveLength(1);
  });

  it('aprova no ambiente de testes', async () => {
    const res = await t.http().post('/v1/store/payments/sandbox-approve').set(bearer(owner.token)).expect(200);
    expect(res.body.account).toMatchObject({ ready: true, status: { general: 'APPROVED' } });
  });

  it('recebe a situação da conta pelo aviso do Asaas, só com a senha certa', async () => {
    const body = {
      id: 'evt_1',
      event: 'ACCOUNT_STATUS_DOCUMENT_REJECTED',
      account: { id: 'acc_1' },
      accountStatus: { documentation: 'REJECTED', general: 'PENDING', inventado: 'X' },
    };
    await t.http().post('/v1/public/asaas/webhook').send(body).expect(401);
    await t.http().post('/v1/public/asaas/webhook').set('asaas-access-token', 'errado').send(body).expect(401);
    await t.http().post('/v1/public/asaas/webhook').set('asaas-access-token', WEBHOOK_TOKEN).send(body).expect(200);
    const res = await view();
    expect(res.body.account.status).toMatchObject({ documentation: 'REJECTED', general: 'PENDING', bankAccountInfo: 'APPROVED' });
    expect(res.body.account.ready).toBe(false);
  });

  it('devolve a mensagem do Asaas e libera nova tentativa quando a abertura falha', async () => {
    const other = await signup(t, 'falha');
    await t.http().patch('/v1/store').set(bearer(other.token)).send({ ...storeData, email: 'repetido@exemplo.com' }).expect(200);
    const res = await t.http().post('/v1/store/payments').set(bearer(other.token)).send({ incomeCents: 500000, companyType: 'MEI' }).expect(422);
    expect(res.body.message).toBe('O email informado já está em uso.');
    const after = await t.http().get('/v1/store/payments').set(bearer(other.token)).expect(200);
    expect(after.body.account).toBeNull();
  });

  it('só o dono vê e ativa', async () => {
    const r = await t
      .http()
      .post('/v1/store/members')
      .set(bearer(owner.token))
      .send({ name: 'Equipe', email: `equipe${Date.now()}@exemplo.com`, role: 'staff', password: 'senha-forte-123' })
      .expect(201);
    const login = await t.http().post('/v1/auth/login').send({ email: r.body.email, password: 'senha-forte-123' }).expect(200);
    await t.http().get('/v1/store/payments').set(bearer(login.body.accessToken)).expect(403);
    await t.http().post('/v1/store/payments/refresh').set(bearer(login.body.accessToken)).expect(403);
  });
});
