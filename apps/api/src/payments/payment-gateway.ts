/**
 * Camada própria de pagamento: o resto da API fala só com esta interface, e o
 * Asaas é a primeira implementação (dá para trocar ou somar gateways depois).
 * A classe abstrata também é o token de injeção (os testes trocam por uma falsa).
 */

export const ACCOUNT_STEP_STATUS = ['PENDING', 'AWAITING_APPROVAL', 'APPROVED', 'REJECTED'] as const;
export type AccountStepStatus = (typeof ACCOUNT_STEP_STATUS)[number];

/** Situação da conta de recebimento do lojista, por etapa da aprovação. */
export type AccountStatus = {
  commercialInfo: AccountStepStatus;
  bankAccountInfo: AccountStepStatus;
  documentation: AccountStepStatus;
  general: AccountStepStatus;
};

export const COMPANY_TYPES = ['MEI', 'LIMITED', 'INDIVIDUAL', 'ASSOCIATION'] as const;
export type CompanyType = (typeof COMPANY_TYPES)[number];

/** Dados para abrir a conta de recebimento (subconta) de uma loja. */
export type NewAccount = {
  name: string;
  email: string;
  /** CPF ou CNPJ, só dígitos. */
  document: string;
  /** Pessoa física. */
  birthDate?: string;
  /** Pessoa jurídica. */
  companyType?: CompanyType;
  mobilePhone: string;
  phone?: string;
  /** Faturamento (ou renda) mensal, em centavos. */
  incomeCents: number;
  address: { zip: string; street: string; number: string; complement?: string; district: string };
  /** Onde o gateway avisa mudanças (pagamentos, aprovação); sem ele, só consultando. */
  webhook?: { url: string; token: string; email: string };
};

export type CreatedAccount = { accountId: string; walletId: string; apiKey: string };

export type ChargeMethod = 'pix' | 'card';

/** Cobrança de um pedido, feita na conta do lojista. */
export type NewCharge = {
  method: ChargeMethod;
  customer: { name: string; email: string; document: string; phone: string };
  valueCents: number;
  /** Data de vencimento (AAAA-MM-DD). */
  dueDate: string;
  description: string;
  /** Volta nos avisos do gateway: `<loja>:<pedido>`. */
  reference: string;
  /** Parte da plataforma (comissão), em valor fixo. */
  split?: { walletId: string; cents: number };
};

export type Charge = {
  id: string;
  /** Página de pagamento do gateway (é por ela que o cliente paga no cartão). */
  invoiceUrl: string;
  pix?: { payload: string; image: string; expiresAt: Date | null };
};

/**
 * Situação da cobrança: `paid` (pago ou confirmado), `pending`, `expired`
 * (vencida ou apagada: não dá mais para pagar), `refunded` (estornada ou contestada).
 */
export type ChargeStatus = 'pending' | 'paid' | 'expired' | 'refunded';

/** Erro do gateway com mensagem para o lojista (ex.: e-mail já usado em outra conta). */
export class GatewayError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export abstract class PaymentGateway {
  /** A plataforma tem credenciais (sem elas, a ativação fica indisponível). */
  abstract enabled(): boolean;
  /** Ambiente de testes (libera a aprovação manual da conta). */
  abstract sandbox(): boolean;
  abstract createAccount(input: NewAccount): Promise<CreatedAccount>;
  /** Situação atual, consultada com a chave da própria conta do lojista. */
  abstract accountStatus(apiKey: string): Promise<AccountStatus>;
  /** Só no ambiente de testes: aprova a conta na hora. */
  abstract approveSandboxAccount(apiKey: string): Promise<AccountStatus>;
  /** Garante uma chave Pix (aleatória) na conta do lojista: sem ela o gateway não cobra no Pix. */
  abstract ensurePixKey(apiKey: string): Promise<void>;
  /** Cria a cobrança na conta do lojista (o cliente é criado ou reaproveitado pelo CPF). */
  abstract createCharge(apiKey: string, input: NewCharge): Promise<Charge>;
  abstract chargeStatus(apiKey: string, chargeId: string): Promise<ChargeStatus>;
  /** Apaga a cobrança para ela não poder mais ser paga (pedido expirado). */
  abstract cancelCharge(apiKey: string, chargeId: string): Promise<void>;
}
