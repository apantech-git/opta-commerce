import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import {
  ACCOUNT_STEP_STATUS,
  type AccountStatus,
  type AccountStepStatus,
  type Charge,
  type ChargeStatus,
  type CreatedAccount,
  type CreatedSubscription,
  GatewayError,
  type NewAccount,
  type NewCharge,
  type NewSubscription,
  PaymentGateway,
  type SubscriptionCharge,
  type SubscriptionInfo,
} from './payment-gateway.js';

/** Eventos que as subcontas avisam: aprovação da conta e pagamentos. */
const WEBHOOK_EVENTS = [
  ...['GENERAL_APPROVAL', 'COMMERCIAL_INFO', 'DOCUMENT', 'BANK_ACCOUNT_INFO'].flatMap((step) =>
    ACCOUNT_STEP_STATUS.map((s) => `ACCOUNT_STATUS_${step}_${s}`),
  ),
  'ACCOUNT_STATUS_COMMERCIAL_INFO_EXPIRING_SOON',
  'ACCOUNT_STATUS_COMMERCIAL_INFO_EXPIRED',
  'PAYMENT_CONFIRMED',
  'PAYMENT_RECEIVED',
  'PAYMENT_OVERDUE',
  'PAYMENT_DELETED',
  'PAYMENT_REFUNDED',
  'PAYMENT_PARTIALLY_REFUNDED',
  'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED',
  'SUBSCRIPTION_INACTIVATED',
  'SUBSCRIPTION_DELETED',
  'PAYMENT_REPROVED_BY_RISK_ANALYSIS',
  'PAYMENT_CHARGEBACK_REQUESTED',
];

/** Situação de uma cobrança da assinatura no cartão. Vencida sem pagamento: o cartão foi recusado. */
function subscriptionChargeStatus(status: string | undefined): SubscriptionCharge['status'] {
  switch (status) {
    case 'RECEIVED':
    case 'CONFIRMED':
    case 'RECEIVED_IN_CASH':
      return 'paid';
    case 'OVERDUE':
      return 'failed';
    case 'REFUNDED':
    case 'REFUND_REQUESTED':
    case 'REFUND_IN_PROGRESS':
    case 'CHARGEBACK_REQUESTED':
    case 'CHARGEBACK_DISPUTE':
    case 'AWAITING_CHARGEBACK_REVERSAL':
      return 'refunded';
    default:
      return 'pending';
  }
}

/** Centavos para reais com duas casas (o Asaas recebe valores em reais). */
const toReais = (cents: number) => Number((cents / 100).toFixed(2));

const step = (v: unknown): AccountStepStatus =>
  ACCOUNT_STEP_STATUS.includes(v as AccountStepStatus) ? (v as AccountStepStatus) : 'PENDING';

/** Cliente da API v3 do Asaas (https://docs.asaas.com). */
@Injectable()
export class AsaasGateway extends PaymentGateway {
  private readonly log = new Logger('Asaas');
  private readonly url: string;
  private readonly key: string;

  constructor(config: ConfigService<Env, true>) {
    super();
    this.url = config.get('ASAAS_API_URL', { infer: true }).replace(/\/$/, '');
    this.key = config.get('ASAAS_API_KEY', { infer: true });
  }

  enabled() {
    return this.key !== '';
  }

  sandbox() {
    return this.url.includes('sandbox');
  }

  async createAccount(input: NewAccount): Promise<CreatedAccount> {
    const body = {
      name: input.name,
      email: input.email,
      cpfCnpj: input.document,
      birthDate: input.birthDate,
      companyType: input.companyType,
      mobilePhone: input.mobilePhone,
      phone: input.phone,
      incomeValue: input.incomeCents / 100,
      address: input.address.street,
      addressNumber: input.address.number,
      complement: input.address.complement || undefined,
      province: input.address.district,
      postalCode: input.address.zip,
      webhooks: input.webhook && [
        {
          name: 'Opta Commerce',
          url: input.webhook.url,
          email: input.webhook.email,
          authToken: input.webhook.token,
          enabled: true,
          interrupted: false,
          apiVersion: 3,
          sendType: 'SEQUENTIALLY',
          events: WEBHOOK_EVENTS,
        },
      ],
    };
    const res = await this.call<{ id: string; walletId: string; accessToken?: { apiKey?: string } }>(this.key, 'POST', '/accounts', body);
    const apiKey = res.accessToken?.apiKey;
    if (!res.id || !res.walletId || !apiKey) {
      // A conta existe no Asaas, mas sem a chave não dá para cobrar por ela.
      this.log.error(`Subconta ${res.id} criada sem chave de API na resposta.`);
      throw new GatewayError('O Asaas criou a conta, mas não devolveu a chave de acesso. Fale com o suporte da Opta.', 502);
    }
    return { accountId: res.id, walletId: res.walletId, apiKey };
  }

  async accountStatus(apiKey: string): Promise<AccountStatus> {
    return this.toStatus(await this.call(apiKey, 'GET', '/myAccount/status/'));
  }

  async approveSandboxAccount(apiKey: string): Promise<AccountStatus> {
    if (!this.sandbox()) throw new GatewayError('Aprovação manual só existe no ambiente de testes.', 400);
    return this.toStatus(await this.call(apiKey, 'POST', '/sandbox/myAccount/approve', {}));
  }

  async ensurePixKey(apiKey: string): Promise<void> {
    const keys = await this.call<{ data?: { status?: string }[] }>(apiKey, 'GET', '/pix/addressKeys?limit=10');
    if (keys.data?.some((k) => k.status !== 'DELETED' && k.status !== 'ERROR')) return;
    await this.call(apiKey, 'POST', '/pix/addressKeys', { type: 'EVP' });
  }

  async createCharge(apiKey: string, input: NewCharge): Promise<Charge> {
    const customer = await this.customerId(apiKey, input.customer);
    const split = input.split && input.split.cents > 0 ? [{ walletId: input.split.walletId, fixedValue: toReais(input.split.cents) }] : undefined;
    const payment = await this.call<{ id: string; invoiceUrl?: string }>(apiKey, 'POST', '/payments', {
      customer,
      billingType: input.method === 'pix' ? 'PIX' : 'CREDIT_CARD',
      value: toReais(input.valueCents),
      dueDate: input.dueDate,
      description: input.description,
      externalReference: input.reference,
      split,
    });
    const charge: Charge = { id: payment.id, invoiceUrl: payment.invoiceUrl ?? '' };
    if (input.method === 'pix') {
      const qr = await this.call<{ encodedImage?: string; payload?: string; expirationDate?: string }>(
        apiKey,
        'GET',
        `/payments/${payment.id}/pixQrCode`,
      );
      if (!qr.payload || !qr.encodedImage) {
        throw new GatewayError('O Asaas não gerou o Pix desta compra. Tente de novo em instantes.', 502);
      }
      // O Asaas manda a data no horário de Brasília, sem fuso.
      const exp = qr.expirationDate ? new Date(`${qr.expirationDate.replace(' ', 'T')}-03:00`) : null;
      charge.pix = { payload: qr.payload, image: qr.encodedImage, expiresAt: exp && !Number.isNaN(exp.getTime()) ? exp : null };
    }
    return charge;
  }

  async chargeStatus(apiKey: string, chargeId: string): Promise<ChargeStatus> {
    let p: { status?: string; deleted?: boolean };
    try {
      p = await this.call(apiKey, 'GET', `/payments/${encodeURIComponent(chargeId)}`);
    } catch (err) {
      if (err instanceof GatewayError && err.status === 404) return 'expired';
      throw err;
    }
    if (p.deleted) return 'expired';
    switch (p.status) {
      case 'RECEIVED':
      case 'CONFIRMED':
      case 'RECEIVED_IN_CASH':
        return 'paid';
      case 'OVERDUE':
        return 'expired';
      case 'REFUNDED':
      case 'REFUND_REQUESTED':
      case 'REFUND_IN_PROGRESS':
      case 'CHARGEBACK_REQUESTED':
      case 'CHARGEBACK_DISPUTE':
      case 'AWAITING_CHARGEBACK_REVERSAL':
        return 'refunded';
      default:
        return 'pending';
    }
  }

  async cancelCharge(apiKey: string, chargeId: string): Promise<void> {
    try {
      await this.call(apiKey, 'DELETE', `/payments/${encodeURIComponent(chargeId)}`);
    } catch (err) {
      // Já apagada: nada a fazer.
      if (err instanceof GatewayError && err.status === 404) return;
      throw err;
    }
  }

  async createSubscription(apiKey: string, input: NewSubscription): Promise<CreatedSubscription> {
    const customer = await this.customerId(apiKey, input.customer);
    const split = input.split && input.split.cents > 0 ? [{ walletId: input.split.walletId, fixedValue: toReais(input.split.cents) }] : undefined;
    const sub = await this.call<{ id: string; creditCard?: { creditCardNumber?: string; creditCardBrand?: string } }>(
      apiKey,
      'POST',
      '/subscriptions',
      {
        customer,
        billingType: 'CREDIT_CARD',
        cycle: 'MONTHLY',
        value: toReais(input.valueCents),
        nextDueDate: input.nextDueDate,
        description: input.description,
        externalReference: input.reference,
        split,
        creditCard: {
          holderName: input.card.holderName,
          number: input.card.number,
          expiryMonth: input.card.expiryMonth,
          expiryYear: input.card.expiryYear,
          ccv: input.card.ccv,
        },
        creditCardHolderInfo: {
          name: input.holder.name,
          email: input.holder.email,
          cpfCnpj: input.holder.document,
          postalCode: input.holder.zip,
          addressNumber: input.holder.addressNumber,
          mobilePhone: input.holder.phone,
        },
        remoteIp: input.remoteIp,
      },
      // O Asaas pede ao menos 60 s na criação (e nada de repetir sozinho: pode duplicar).
      60_000,
    );
    return {
      id: sub.id,
      card: { brand: sub.creditCard?.creditCardBrand ?? '', last4: sub.creditCard?.creditCardNumber?.slice(-4) ?? input.card.number.slice(-4) },
    };
  }

  async subscriptionCharges(apiKey: string, subscriptionId: string): Promise<SubscriptionCharge[]> {
    const res = await this.call<{ data?: { id: string; status?: string; deleted?: boolean; dueDate?: string; value?: number; paymentDate?: string | null; confirmedDate?: string | null }[] }>(
      apiKey,
      'GET',
      `/subscriptions/${encodeURIComponent(subscriptionId)}/payments?limit=100`,
    );
    return (res.data ?? [])
      .map((p) => {
        const paidOn = p.confirmedDate || p.paymentDate;
        return {
          id: p.id,
          status: p.deleted ? ('expired' as const) : subscriptionChargeStatus(p.status),
          dueDate: p.dueDate ?? '',
          valueCents: Math.round((p.value ?? 0) * 100),
          paidAt: paidOn ? new Date(`${paidOn}T12:00:00-03:00`) : null,
        };
      })
      .sort((x, y) => x.dueDate.localeCompare(y.dueDate));
  }

  async subscriptionInfo(apiKey: string, subscriptionId: string): Promise<SubscriptionInfo> {
    const s = await this.call<{ status?: string; deleted?: boolean; nextDueDate?: string }>(apiKey, 'GET', `/subscriptions/${encodeURIComponent(subscriptionId)}`);
    return { active: !s.deleted && s.status === 'ACTIVE', nextDueDate: s.nextDueDate ?? null };
  }

  async cancelSubscription(apiKey: string, subscriptionId: string): Promise<void> {
    try {
      await this.call(apiKey, 'DELETE', `/subscriptions/${encodeURIComponent(subscriptionId)}`);
    } catch (err) {
      if (err instanceof GatewayError && err.status === 404) return;
      throw err;
    }
  }

  /** Cliente na conta do lojista: o mesmo CPF reaproveita o cadastro. Os avisos do Asaas ficam desligados (quem avisa é a loja). */
  private async customerId(apiKey: string, c: NewCharge['customer']) {
    const found = await this.call<{ data?: { id: string }[] }>(apiKey, 'GET', `/customers?cpfCnpj=${encodeURIComponent(c.document)}&limit=1`);
    const existing = found.data?.[0]?.id;
    if (existing) return existing;
    const created = await this.call<{ id: string }>(apiKey, 'POST', '/customers', {
      name: c.name,
      cpfCnpj: c.document,
      email: c.email,
      mobilePhone: c.phone || undefined,
      notificationDisabled: true,
    });
    return created.id;
  }

  private toStatus(r: Record<string, unknown>): AccountStatus {
    return {
      commercialInfo: step(r.commercialInfo),
      bankAccountInfo: step(r.bankAccountInfo),
      documentation: step(r.documentation),
      general: step(r.general),
    };
  }

  private async call<T = Record<string, unknown>>(apiKey: string, method: string, path: string, body?: unknown, timeoutMs = 20_000): Promise<T> {
    let res: Response;
    try {
      res = await fetch(this.url + path, {
        method,
        headers: {
          access_token: apiKey,
          'Content-Type': 'application/json',
          'User-Agent': 'opta-commerce',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      this.log.warn(`${method} ${path}: ${(err as Error).message}`);
      throw new GatewayError('O Asaas não respondeu agora. Tente de novo em instantes.', 503);
    }
    const data = (await res.json().catch(() => ({}))) as T & { errors?: { code?: string; description?: string }[] };
    if (res.ok) return data;
    // Erros de validação do Asaas vêm em português e servem para o lojista.
    const description = data.errors?.map((e) => e.description).filter(Boolean).join(' ');
    this.log.warn(`${method} ${path}: HTTP ${res.status} ${data.errors?.map((e) => e.code).join(',') ?? ''}`);
    if (res.status === 400 && description) throw new GatewayError(description, 422);
    if (res.status === 404) throw new GatewayError('Não encontrado no Asaas.', 404);
    if (res.status === 401) throw new GatewayError('A chave de acesso ao Asaas foi recusada. Fale com o suporte da Opta.', 502);
    throw new GatewayError('O Asaas recusou o pedido agora. Tente de novo em instantes.', 502);
  }
}
