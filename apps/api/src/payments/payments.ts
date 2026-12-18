import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Body, Controller, Get, HttpCode, Injectable, Logger, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { z } from 'zod';
import type { AuthUser } from '../common/auth-user.js';
import { apiError, conflict, notFound, unprocessable } from '../common/errors.js';
import { StorePolicy } from '../common/store.policy.js';
import type { Env } from '../config/env.js';
import { STORE_MODEL, type Store } from '../stores/store.schema.js';
import {
  ACCOUNT_STEP_STATUS,
  type AccountStatus,
  type AccountStepStatus,
  COMPANY_TYPES,
  GatewayError,
  PaymentGateway,
} from './payment-gateway.js';
import { SecretBox } from './secret-box.js';

export const activateSchema = z.object({
  /** Faturamento (ou renda) mensal em centavos. */
  incomeCents: z
    .number()
    .int()
    .min(100, 'Informe o faturamento mensal.')
    .max(100_000_000_00, 'Valor alto demais.'),
  companyType: z.enum(COMPANY_TYPES).optional(),
  birthDate: z.iso.date('Data inválida.').optional(),
});
export type ActivateDto = z.infer<typeof activateSchema>;

/** O que falta nos dados da loja para abrir a conta (nomes como na tela de Dados da loja). */
/** Campos de Dados da loja que o Asaas exige (o painel mostra os que faltam na aba Pagamentos). */
export type MissingField = 'document' | 'email' | 'whatsapp' | 'address';
const MISSING_LABEL: Record<MissingField, string> = {
  document: 'CNPJ ou CPF',
  email: 'E-mail de contato',
  whatsapp: 'WhatsApp (celular)',
  address: 'Endereço',
};

function missingFields(s: Store): MissingField[] {
  const missing: MissingField[] = [];
  if (!s.document) missing.push('document');
  if (!s.email) missing.push('email');
  if (!s.whatsapp && !(s.phone && s.phone.length === 11)) missing.push('whatsapp');
  if (!s.address?.zip) missing.push('address');
  return missing;
}

function missingData(s: Store): string[] {
  return missingFields(s).map((k) => MISSING_LABEL[k]);
}

/** Mensagem curta da situação geral, para o painel. */
export function paymentsView(s: Store, gateway: PaymentGateway) {
  const p = s.payments;
  return {
    available: gateway.enabled(),
    sandbox: gateway.sandbox(),
    documentType: s.documentType ?? null,
    missing: missingData(s),
    missingFields: missingFields(s),
    account:
      p?.state === 'active'
        ? {
            status: p.status as AccountStatus,
            ready: p.status?.general === 'APPROVED',
            email: s.email ?? null,
            activatedAt: p.activatedAt ?? null,
            checkedAt: p.checkedAt ?? null,
          }
        : null,
  };
}

@Injectable()
export class PaymentsService {
  private readonly log = new Logger('Pagamentos');
  private readonly box: SecretBox;

  constructor(
    @InjectModel(STORE_MODEL) private readonly stores: Model<Store>,
    private readonly gateway: PaymentGateway,
    private readonly config: ConfigService<Env, true>,
  ) {
    this.box = new SecretBox(config.get('PAYMENTS_SECRET', { infer: true }), config.get('JWT_SECRET', { infer: true }));
  }

  async view(storeId: string) {
    return paymentsView(await this.store(storeId), this.gateway);
  }

  /**
   * Abre a conta de recebimento (subconta) com os dados da loja. A loja é
   * marcada antes da chamada, para dois cliques não abrirem duas contas.
   */
  async activate(storeId: string, dto: ActivateDto) {
    if (!this.gateway.enabled()) {
      throw apiError(503, 'PAYMENTS_UNAVAILABLE', 'Os pagamentos ainda não estão configurados na plataforma.');
    }
    const store = await this.store(storeId);
    const missing = missingData(store);
    if (missing.length) throw unprocessable(`Complete os dados da loja antes: ${missing.join(', ')}.`);
    const isCompany = store.documentType === 'cnpj';
    if (isCompany && !dto.companyType) throw unprocessable('Informe o tipo de empresa.', { companyType: 'Escolha o tipo de empresa.' });
    if (!isCompany && !dto.birthDate) throw unprocessable('Informe a data de nascimento.', { birthDate: 'Informe a data de nascimento.' });

    const claimed = await this.stores.updateOne(
      { _id: storeId, payments: { $exists: false } },
      { $set: { payments: { provider: 'asaas', state: 'creating' } } },
    );
    if (claimed.modifiedCount !== 1) throw conflict('PAYMENTS_EXISTS', 'Os pagamentos desta loja já foram ativados.');

    const mobile = store.whatsapp || store.phone!;
    try {
      const account = await this.gateway.createAccount({
        name: store.legalName || store.name,
        email: store.email!,
        document: store.document!,
        birthDate: isCompany ? undefined : dto.birthDate,
        companyType: isCompany ? dto.companyType : undefined,
        mobilePhone: mobile,
        phone: store.phone && store.phone !== mobile ? store.phone : undefined,
        incomeCents: dto.incomeCents,
        address: {
          zip: store.address!.zip!,
          street: store.address!.street!,
          number: store.address!.number!,
          complement: store.address!.complement ?? undefined,
          district: store.address!.district!,
        },
        webhook: this.webhook(store.email!),
      });
      // Com a conta criada, guardar a chave é o mais importante: ela não pode ser lida de novo no Asaas.
      const sealed = this.box.seal(account.apiKey);
      await this.stores.updateOne(
        { _id: storeId },
        {
          $set: {
            payments: {
              provider: 'asaas',
              state: 'active',
              accountId: account.accountId,
              walletId: account.walletId,
              apiKeySealed: sealed,
              status: { commercialInfo: 'PENDING', bankAccountInfo: 'PENDING', documentation: 'PENDING', general: 'PENDING' },
              incomeCents: dto.incomeCents,
              companyType: isCompany ? dto.companyType : undefined,
              birthDate: isCompany ? undefined : dto.birthDate,
              activatedAt: new Date(),
            },
          },
        },
      );
      this.log.log(`Loja ${storeId}: subconta ${account.accountId} criada.`);
    } catch (err) {
      await this.stores.updateOne({ _id: storeId, 'payments.state': 'creating' }, { $unset: { payments: 1 } });
      throw this.toHttp(err);
    }
    // A situação inicial vem logo depois (sem travar a ativação se o Asaas demorar).
    return this.refresh(storeId).catch(() => this.view(storeId));
  }

  /** Consulta a situação da conta no gateway e guarda. */
  async refresh(storeId: string) {
    const store = await this.store(storeId);
    const apiKey = this.apiKeyOf(store);
    try {
      const status = await this.gateway.accountStatus(apiKey);
      await this.saveStatus(storeId, status);
    } catch (err) {
      throw this.toHttp(err);
    }
    return this.view(storeId);
  }

  /** Ambiente de testes: aprova a conta na hora (no real, o Asaas analisa os documentos). */
  async approveSandbox(storeId: string) {
    if (!this.gateway.sandbox()) throw notFound();
    const store = await this.store(storeId);
    try {
      await this.saveStatus(storeId, await this.gateway.approveSandboxAccount(this.apiKeyOf(store)));
    } catch (err) {
      throw this.toHttp(err);
    }
    return this.view(storeId);
  }

  /** Aviso do gateway sobre a situação da conta (webhook). */
  async onAccountStatus(accountId: string, status: Partial<Record<keyof AccountStatus, unknown>>) {
    const clean = Object.fromEntries(
      Object.entries(status)
        .filter(([k, v]) => ['commercialInfo', 'bankAccountInfo', 'documentation', 'general'].includes(k) && ACCOUNT_STEP_STATUS.includes(v as AccountStepStatus))
        .map(([k, v]) => [`payments.status.${k}`, v]),
    );
    if (!Object.keys(clean).length) return;
    await this.stores.updateOne({ 'payments.accountId': accountId }, { $set: { ...clean, 'payments.checkedAt': new Date() } });
    if (clean['payments.status.general'] === 'APPROVED') {
      const store = await this.stores.findOne({ 'payments.accountId': accountId }).lean();
      if (store) await this.ensurePix(store as Store).catch((err) => this.log.warn(`Conta ${accountId}: chave Pix não criada agora (${(err as Error).message}).`));
    }
  }

  private async saveStatus(storeId: string, status: AccountStatus) {
    await this.stores.updateOne({ _id: storeId }, { $set: { 'payments.status': status, 'payments.checkedAt': new Date() } });
    // Conta aprovada já sai pronta para o Pix (se falhar agora, o primeiro Pix tenta de novo).
    if (status.general === 'APPROVED') {
      const store = await this.store(storeId);
      await this.ensurePix(store).catch((err) => this.log.warn(`Loja ${storeId}: chave Pix não criada agora (${(err as Error).message}).`));
    }
  }

  /** Cria a chave Pix da conta do lojista, uma vez. */
  async ensurePix(store: Store & { _id?: unknown }) {
    if (store.payments?.pixKey) return;
    try {
      await this.gateway.ensurePixKey(this.apiKeyOf(store));
    } catch (err) {
      throw this.toHttp(err);
    }
    await this.stores.updateOne({ _id: store._id }, { $set: { 'payments.pixKey': true } });
  }

  /** Chave da conta do lojista no gateway (só dentro da API). */
  apiKeyOf(store: Store) {
    if (store.payments?.state !== 'active' || !store.payments.apiKeySealed) {
      throw conflict('PAYMENTS_NOT_ACTIVE', 'Os pagamentos desta loja ainda não foram ativados.');
    }
    return this.box.open(store.payments.apiKeySealed);
  }

  /** Avisos só com endereço público (HTTPS) e senha configurada; no ambiente local, só consultando. */
  private webhook(storeEmail: string) {
    const token = this.config.get('ASAAS_WEBHOOK_TOKEN', { infer: true });
    const base = this.config.get('PUBLIC_URL', { infer: true }).replace(/\/$/, '');
    if (!token || !base.startsWith('https://')) return undefined;
    return {
      url: `${base}/v1/public/asaas/webhook`,
      token,
      email: this.config.get('ASAAS_NOTIFY_EMAIL', { infer: true }) || storeEmail,
    };
  }

  private async store(storeId: string): Promise<Store> {
    const store = await this.stores.findById(storeId).lean();
    if (!store) throw notFound('Loja não encontrada.');
    return store as Store;
  }

  /** Erro do gateway para a resposta HTTP, com a mensagem para quem vê. */
  toHttp(err: unknown): unknown {
    if (err instanceof GatewayError) {
      return err.status === 422 ? unprocessable(err.message) : apiError(err.status, 'GATEWAY', err.message);
    }
    return err;
  }
}

@Controller('store/payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  @Can(StorePolicy, 'manage')
  view(@CurrentUser() user: AuthUser) {
    return this.payments.view(user.storeId);
  }

  @Post()
  @Can(StorePolicy, 'manage')
  activate(@CurrentUser() user: AuthUser, @Body({ schema: activateSchema }) dto: ActivateDto) {
    return this.payments.activate(user.storeId, dto);
  }

  @Post('refresh')
  @HttpCode(200)
  @Can(StorePolicy, 'manage')
  refresh(@CurrentUser() user: AuthUser) {
    return this.payments.refresh(user.storeId);
  }

  @Post('sandbox-approve')
  @HttpCode(200)
  @Can(StorePolicy, 'manage')
  approveSandbox(@CurrentUser() user: AuthUser) {
    return this.payments.approveSandbox(user.storeId);
  }
}
