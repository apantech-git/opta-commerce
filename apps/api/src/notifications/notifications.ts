import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Controller, Get, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { PRODUCT_MODEL, type Product } from '../catalog/catalog.schemas.js';
import { CONVERSATION_MODEL, type Conversation } from '../chat/chat.schemas.js';
import type { AuthUser } from '../common/auth-user.js';
import { notFound } from '../common/errors.js';
import { StorePolicy } from '../common/store.policy.js';
import { ORDER_MODEL, type Order } from '../orders/orders.schemas.js';
import { StockService } from '../stock/stock.js';
import { SOCIAL_ACCOUNT_MODEL, type SocialAccount } from '../social/social.schema.js';
import { SUBSCRIPTION_MODEL, type Subscription } from '../subscriptions/subscription.schema.js';
import { STORE_MODEL, type Store } from '../stores/store.schema.js';

/**
 * - `setup`: passo da configuração da loja que falta (some quando é feito).
 * - `action`: algo esperando o lojista agora (pedidos para enviar, conta recusada).
 * - `info`: andamento, sem nada a fazer (conta em análise).
 */
export type NoticeKind = 'setup' | 'action' | 'info';

export type Notice = {
  /** Muda quando o conteúdo muda: o painel marca como "nova" só o que ainda não viu. */
  id: string;
  kind: NoticeKind;
  title: string;
  body: string;
  href: string;
  cta: string;
};

/** Passos para a loja vender pelo site, na ordem em que fazem sentido. */
export type SetupStep = { key: 'profile' | 'address' | 'products' | 'appearance' | 'payments'; label: string; done: boolean };

/** Situação da conta de recebimento no Asaas. */
export type PaymentsState = 'none' | 'review' | 'rejected' | 'approved';

export function paymentsState(store: Pick<Store, 'payments'>): PaymentsState {
  const pay = store.payments;
  if (!pay || pay.state !== 'active') return 'none';
  const s = pay.status ?? {};
  if (s.general === 'APPROVED') return 'approved';
  const items = [s.commercialInfo, s.bankAccountInfo, s.documentation, s.general];
  return items.includes('REJECTED') ? 'rejected' : 'review';
}

/** O que falta nos dados da loja (aparecem para os clientes e o Asaas pede). */
export function profileMissing(store: Pick<Store, 'document' | 'legalName' | 'email' | 'whatsapp'>) {
  return [
    !store.document && 'CPF ou CNPJ',
    !store.legalName && 'razão social ou nome completo',
    !store.email && 'e-mail',
    !store.whatsapp && 'WhatsApp',
  ].filter((v): v is string => !!v);
}

/** Os cinco passos da configuração (usados no sino do lojista e na administração da Opta). */
export function setupSteps(store: Store, activeProducts: number): SetupStep[] {
  return [
    { key: 'profile', label: 'Dados da loja', done: profileMissing(store).length === 0 },
    { key: 'address', label: 'Endereço de envio', done: !!store.address?.zip },
    { key: 'products', label: 'Produtos à venda', done: activeProducts > 0 },
    { key: 'appearance', label: 'Aparência', done: !!store.appearance },
    { key: 'payments', label: 'Pagamentos aprovados', done: paymentsState(store) === 'approved' },
  ];
}

/** Rótulos dos itens que o Asaas analisa. */
const ASAAS_ITEMS: Record<string, string> = {
  commercialInfo: 'dados comerciais',
  bankAccountInfo: 'conta bancária',
  documentation: 'documentos',
};

/**
 * Avisos do sino do Dashboard, calculados na hora a partir do estado da loja:
 * nada fica guardado, então um aviso some assim que o lojista resolve o que ele pede.
 */
@Injectable()
export class NotificationsService {
  constructor(
    @InjectModel(STORE_MODEL) private readonly stores: Model<Store>,
    @InjectModel(PRODUCT_MODEL) private readonly products: Model<Product>,
    @InjectModel(ORDER_MODEL) private readonly orders: Model<Order>,
    @InjectModel(CONVERSATION_MODEL) private readonly conversations: Model<Conversation>,
    @InjectModel(SUBSCRIPTION_MODEL) private readonly subscriptions: Model<Subscription>,
    @InjectModel(SOCIAL_ACCOUNT_MODEL) private readonly social: Model<SocialAccount>,
    private readonly stock: StockService,
  ) {}

  async list(user: AuthUser) {
    const store = await this.stores.findById(user.storeId).lean();
    if (!store) throw notFound('Loja não encontrada.');
    const storeId = user.storeId;
    const owner = user.role === 'owner';
    const weekAgo = new Date(Date.now() - 7 * 86_400_000);
    const [products, toShip, stock, unreadChats, canceledSubs, pastDue, igExpired] = await Promise.all([
      this.products.countDocuments({ storeId, status: 'active' }),
      this.orders.countDocuments({ storeId, status: { $in: ['paid', 'preparing'] } }),
      this.stock.summary(storeId),
      this.conversations.find({ storeId, storeUnread: { $gt: 0 } }).select('channel lastMessageAt').sort({ lastMessageAt: -1 }).limit(100).lean(),
      this.subscriptions
        .find({ storeId, status: 'canceled', canceledBy: 'customer', canceledAt: { $gte: weekAgo } })
        .select('canceledAt customer.name item.name')
        .sort({ canceledAt: -1 })
        .limit(50)
        .lean(),
      this.subscriptions.countDocuments({ storeId, status: 'past_due' }),
      this.social.findOne({ storeId, provider: 'instagram', status: 'expired' }).select('username').lean(),
    ]);

    const items: Notice[] = [];

    // Loja suspensa pela Opta: o primeiro aviso, para todos da equipe.
    if (store.status === 'suspended') {
      items.push({
        id: `store-suspended:${store.suspension?.at?.getTime() ?? 0}`,
        kind: 'action',
        title: 'Loja suspensa pela Opta',
        body: store.suspension?.reason
          ? `Motivo: ${store.suspension.reason.replace(/[.!?]?$/, '.')} Enquanto isso, a loja fica fora do ar. Fale com o suporte da Opta.`
          : 'A loja está fora do ar. Fale com o suporte da Opta para entender e reativar.',
        href: '/mensagens?caixa=opta&nova=1',
        cta: 'Falar com a Opta',
      });
    }

    // Mensagens esperando a loja: dos clientes e da Opta. O id muda a cada mensagem nova.
    const fromCustomers = unreadChats.filter((c) => c.channel === 'customer');
    const fromOpta = unreadChats.filter((c) => c.channel === 'support');
    if (fromCustomers.length) {
      const n = fromCustomers.length;
      items.push({
        id: `chat-customers:${n}:${fromCustomers[0]!.lastMessageAt.getTime()}`,
        kind: 'action',
        title: n === 1 ? '1 conversa de cliente sem resposta' : `${n} conversas de clientes sem resposta`,
        body: 'Clientes mandaram mensagens pelo site da loja.',
        href: '/mensagens',
        cta: 'Ver mensagens',
      });
    }
    if (fromOpta.length) {
      items.push({
        id: `chat-opta:${fromOpta.length}:${fromOpta[0]!.lastMessageAt.getTime()}`,
        kind: 'action',
        title: 'A Opta respondeu',
        body: fromOpta.length === 1 ? 'Há uma resposta nova na conversa com a Opta.' : `Há respostas novas em ${fromOpta.length} conversas com a Opta.`,
        href: '/mensagens?caixa=opta',
        cta: 'Ver resposta',
      });
    }

    if (toShip > 0) {
      items.push({
        id: `orders-to-ship:${toShip}`,
        kind: 'action',
        title: toShip === 1 ? '1 pedido para enviar' : `${toShip} pedidos para enviar`,
        body: 'Pagos e esperando a separação ou o envio.',
        href: '/pedidos',
        cta: 'Ver pedidos',
      });
    }

    // Assinaturas: canceladas pelos clientes nos últimos 7 dias e cobranças recusadas.
    if (canceledSubs.length) {
      const n = canceledSubs.length;
      const last = canceledSubs[0]!;
      items.push({
        id: `subs-canceled:${n}:${last.canceledAt?.getTime() ?? 0}`,
        kind: 'action',
        title: n === 1 ? 'Assinatura cancelada pelo cliente' : `${n} assinaturas canceladas por clientes`,
        body:
          n === 1
            ? `${last.customer.name} cancelou a assinatura de ${last.item.name}. Meses já pagos continuam valendo.`
            : 'Nos últimos 7 dias. Meses já pagos continuam valendo e devem ser enviados.',
        href: '/assinaturas?status=canceled',
        cta: 'Ver assinaturas',
      });
    }
    if (pastDue > 0) {
      items.push({
        id: `subs-past-due:${pastDue}`,
        kind: 'info',
        title: pastDue === 1 ? '1 assinatura com cobrança recusada' : `${pastDue} assinaturas com cobrança recusada`,
        body: 'O cartão foi recusado no vencimento. O Asaas tenta de novo; o envio do mês sai quando a cobrança passar.',
        href: '/assinaturas?status=past_due',
        cta: 'Ver assinaturas',
      });
    }

    if (igExpired) {
      items.push({
        id: `instagram-expired:${igExpired.username}`,
        kind: 'action',
        title: 'Reconecte o Instagram',
        body: `O acesso a @${igExpired.username} venceu ou foi removido. Os números param de atualizar até conectar de novo.`,
        href: '/redes-sociais',
        cta: 'Reconectar',
      });
    }

    if (stock.low > 0 || stock.out > 0) {
      const parts = [
        stock.out > 0 && (stock.out === 1 ? '1 variação esgotada' : `${stock.out} variações esgotadas`),
        stock.low > 0 && (stock.low === 1 ? '1 no estoque mínimo' : `${stock.low} no estoque mínimo`),
      ].filter((v): v is string => !!v);
      items.push({
        id: `stock:${stock.out}:${stock.low}`,
        kind: 'action',
        title: 'Estoque para repor',
        body: `${listPt(parts)}. Produto esgotado não pode ser comprado na loja.`,
        href: stock.low > 0 ? '/estoque?baixo=1' : '/estoque',
        cta: 'Ver estoque',
      });
    }

    const missing = profileMissing(store);
    const steps = setupSteps(store, products);

    // Configuração da loja: só o dono mexe nos dados, endereço e pagamentos.
    if (owner) {
      if (missing.length) {
        items.push({
          id: `setup-profile:${missing.length}`,
          kind: 'setup',
          title: 'Complete os dados da loja',
          body: `Falta ${listPt(missing)}. Eles aparecem para os clientes e são pedidos para ativar os pagamentos.`,
          href: '/configuracoes?aba=loja',
          cta: 'Completar dados',
        });
      }
      if (!store.address?.zip) {
        items.push({
          id: 'setup-address',
          kind: 'setup',
          title: 'Informe o endereço de envio',
          body: 'É de onde saem as encomendas. Sem ele, a loja não calcula o frete nem fecha pedidos.',
          href: '/configuracoes?aba=loja',
          cta: 'Informar endereço',
        });
      }
      items.push(...this.paymentNotices(store));
    }

    if (products === 0) {
      items.push({
        id: 'setup-products',
        kind: 'setup',
        title: 'Cadastre o primeiro produto',
        body: 'A loja só mostra produtos ativos e com estoque.',
        href: '/produtos/novo',
        cta: 'Cadastrar produto',
      });
    }
    if (owner && !store.appearance) {
      items.push({
        id: 'setup-appearance',
        kind: 'setup',
        title: 'Deixe a loja com a sua cara',
        body: 'Escolha o modelo, as cores e a logo. Até lá, a loja usa o visual padrão.',
        href: '/aparencia',
        cta: 'Personalizar',
      });
    }

    return {
      items,
      setup: owner ? { done: steps.filter((s) => s.done).length, total: steps.length } : null,
    };
  }

  /** Conta de recebimento no Asaas: abrir, acompanhar a análise ou corrigir o que foi recusado. */
  private paymentNotices(store: Store): Notice[] {
    const pay = store.payments;
    const href = '/configuracoes?aba=pagamentos';
    if (!pay || pay.state !== 'active') {
      return [
        {
          id: 'setup-payments',
          kind: 'setup',
          title: 'Ative os pagamentos com o Asaas',
          body: 'Abra a conta de recebimento da loja para vender por Pix e cartão. O dinheiro das vendas cai nela.',
          href,
          cta: 'Ativar pagamentos',
        },
      ];
    }
    const s = pay.status ?? {};
    if (s.general === 'APPROVED') return [];
    const rejected = Object.entries(ASAAS_ITEMS).filter(([k]) => s[k as keyof typeof s] === 'REJECTED').map(([, v]) => v);
    if (s.general === 'REJECTED' || rejected.length) {
      return [
        {
          id: `payments-rejected:${rejected.join(',')}`,
          kind: 'action',
          title: 'O Asaas recusou a conta de pagamento',
          body: rejected.length
            ? `Revise ${listPt(rejected)} e envie de novo. A loja não vende pelo site até a aprovação.`
            : 'Veja o motivo no Asaas e corrija para a loja vender pelo site.',
          href,
          cta: 'Ver o que corrigir',
        },
      ];
    }
    const waiting = Object.entries(ASAAS_ITEMS).filter(([k]) => s[k as keyof typeof s] !== 'APPROVED').map(([, v]) => v);
    return [
      {
        id: `payments-review:${waiting.join(',')}`,
        kind: 'info',
        title: 'Conta de pagamento em análise',
        body: waiting.length
          ? `O Asaas ainda confere ${listPt(waiting)}. Se pedirem documentos, o aviso chega no e-mail da loja.`
          : 'O Asaas está concluindo a análise. Avisamos aqui quando a loja puder vender.',
        href,
        cta: 'Acompanhar',
      },
    ];
  }
}

/** "a, b e c". */
function listPt(items: string[]) {
  return items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`;
}

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @Can(StorePolicy, 'operate')
  list(@CurrentUser() user: AuthUser) {
    return this.notifications.list(user);
  }
}
