import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Public } from '@nestjs/authentication';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { z } from 'zod';
import { AccountsService, SESSION_HEADER } from '../accounts/accounts.js';
import { PRODUCT_MODEL, type Product, VARIANT_MODEL, type Variant } from '../catalog/catalog.schemas.js';
import { isValidCpf } from '../common/br.js';
import { apiError, notFound, unprocessable } from '../common/errors.js';
import { objectId, oid } from '../common/schemas.js';
import type { Env } from '../config/env.js';
import { ORDER_MODEL, type Order, PAYMENT_METHODS } from '../orders/orders.schemas.js';
import { addressInput, OrdersService } from '../orders/orders.service.js';
import { PaymentGateway } from '../payments/payment-gateway.js';
import { PaymentsService } from '../payments/payments.js';
import { DEFAULT_PARCEL, type Parcel, ShippingError, ShippingProvider } from '../shipping/shipping.js';
import { UploadsService } from '../uploads/uploads.service.js';
import { MarketingService } from '../marketing/marketing.js';
import { STORE_MODEL, type Store } from '../stores/store.schema.js';

/** Quanto tempo o cliente tem para pagar antes de a reserva voltar ao estoque. */
export const PAY_WINDOW_MS = { pix: 60 * 60_000, card: 2 * 60 * 60_000 } as const;
/** Intervalo mínimo entre consultas da cobrança feitas pela página do pedido. */
const SYNC_EVERY_MS = 8_000;
/** De quanto em quanto tempo a API procura pedidos vencidos. */
const SWEEP_EVERY_MS = 60_000;

const onlyDigits = z
  .string()
  .trim()
  .transform((v) => v.replace(/\D/g, ''));

const itemsInput = z
  .array(z.object({ variantId: objectId, quantity: z.number().int().min(1).max(100) }))
  .min(1, 'A sacola está vazia.')
  .max(50, 'A sacola aceita até 50 itens diferentes.');

export const quoteSchema = z.object({
  zip: onlyDigits.pipe(z.string().length(8, 'CEP com 8 dígitos.')),
  items: itemsInput,
});
export type QuoteDto = z.infer<typeof quoteSchema>;

export const checkoutSchema = z.object({
  customer: z.object({
    name: z
      .string()
      .trim()
      .max(120)
      .refine((v) => v.split(/\s+/).filter(Boolean).length >= 2, 'Informe nome e sobrenome.'),
    /** Ignorado: o pedido vai sempre para o e-mail da conta do cliente. */
    email: z.string().max(200).optional(),
    phone: onlyDigits.pipe(z.string().regex(/^\d{10,11}$/, 'Celular com DDD.')),
    document: onlyDigits.pipe(z.string().refine(isValidCpf, 'CPF inválido.')),
    marketingOptIn: z.boolean().default(false),
  }),
  address: addressInput,
  items: itemsInput,
  shippingServiceId: z.string().regex(/^\d{1,10}$/, 'Escolha a forma de entrega.'),
  payment: z.object({ method: z.enum(PAYMENT_METHODS) }),
  customerNote: z.string().trim().max(500).default(''),
  /** Identificador do visitante no Google Analytics (o cookie _ga), mandado só se o cliente aceitou os cookies. */
  analytics: z
    .object({
      gaClientId: z.string().regex(/^\d{1,12}\.\d{1,12}$/),
      gaSessionId: z.string().regex(/^\d{1,12}$/).optional(),
    })
    .optional()
    .catch(undefined),
});
export type CheckoutDto = z.infer<typeof checkoutSchema>;

const slugParam = z.string().trim().toLowerCase().max(120);
const tokenParam = z.string().trim().max(64).default('');

/** AAAA-MM-DD de amanhã, no horário de Brasília (vencimento da cobrança). */
const tomorrowInBrazil = (now: Date) => new Date(now.getTime() + 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

const sameToken = (a: string, b: string | null | undefined) => {
  if (!b) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * Finalização da compra na loja virtual: frete, pedido com reserva de
 * estoque, cobrança no gateway (Pix na própria loja, cartão na página segura
 * do gateway) e a página do pedido que o cliente acompanha.
 *
 * O pedido é pago quando o gateway confirma, seja pelo aviso (webhook) ou
 * pela consulta que a página do pedido faz. Pedidos que vencem sem pagamento
 * são cancelados e a reserva volta ao estoque.
 */
@Injectable()
export class CheckoutService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Checkout');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @InjectModel(STORE_MODEL) private readonly stores: Model<Store>,
    @InjectModel(PRODUCT_MODEL) private readonly products: Model<Product>,
    @InjectModel(VARIANT_MODEL) private readonly variants: Model<Variant>,
    @InjectModel(ORDER_MODEL) private readonly orderModel: Model<Order>,
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
    private readonly gateway: PaymentGateway,
    private readonly shipping: ShippingProvider,
    private readonly uploads: UploadsService,
    private readonly config: ConfigService<Env, true>,
    private readonly accounts: AccountsService,
    private readonly marketing: MarketingService,
  ) {}

  onModuleInit() {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    this.timer = setInterval(() => void this.sweep().catch((err) => this.log.error(`Varredura: ${(err as Error).message}`)), SWEEP_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** A loja pode vender online agora? A loja mostra a finalização só quando sim. */
  async info(slug: string) {
    const store = await this.store(slug);
    return { available: this.blocker(store) === null };
  }

  async quote(slug: string, dto: QuoteDto) {
    const store = await this.store(slug);
    this.assertReady(store);
    const parcels = await this.parcels(store, dto.items);
    const options = await this.callShipping(() => this.shipping.quote(store.address!.zip!, dto.zip, parcels));
    if (!options.length) throw unprocessable('Nenhuma transportadora entrega neste CEP com estes produtos.', { zip: 'Sem entrega para este CEP.' });
    return { options };
  }

  /**
   * Fecha a compra: confere o frete na transportadora (o preço nunca vem do
   * navegador), cria o pedido com a reserva e gera a cobrança. Se a cobrança
   * falhar, o pedido é cancelado na hora e a reserva liberada.
   */
  async place(slug: string, dto: CheckoutDto, session: string | undefined, now = new Date()) {
    const store = await this.store(slug);
    this.assertReady(store);
    // Só cliente com conta fecha a compra; o pedido fica no cadastro dele, com o e-mail da conta.
    const account = await this.accounts.requireCustomer(String(store._id), session);
    const customer = { ...dto.customer, email: account.email };
    const apiKey = this.payments.apiKeyOf(store);
    const storeId = String(store._id);

    const parcels = await this.parcels(store, dto.items);
    const quoted = await this.callShipping(() => this.shipping.quote(store.address!.zip!, dto.address.zip, parcels, dto.shippingServiceId));
    const option = quoted.find((o) => o.id === dto.shippingServiceId);
    if (!option) {
      throw unprocessable('Essa forma de entrega não está mais disponível para o seu CEP. Escolha outra.', {
        shippingServiceId: 'Escolha outra forma de entrega.',
      });
    }

    const method = dto.payment.method;
    if (method === 'pix') await this.payments.ensurePix(store);
    const created = await this.orders.create(
      storeId,
      {
        customer,
        address: { ...dto.address, recipient: dto.address.recipient || customer.name },
        items: dto.items,
        shippingCents: option.priceCents,
        payment: { method, installments: 1 },
        shipping: { carrier: option.carrier, service: option.service, deadlineDays: option.deadlineDays, serviceId: option.id },
        customerNote: dto.customerNote,
      },
      { at: now },
    );

    const token = randomBytes(18).toString('base64url');
    const expiresAt = new Date(now.getTime() + PAY_WINDOW_MS[method]);
    await this.orderModel.updateOne(
      { storeId, _id: created.id },
      {
        $set: {
          accessToken: token,
          'payment.provider': store.payments!.provider,
          'payment.expiresAt': expiresAt,
          ...(dto.analytics && store.marketing?.ga4Id && { analytics: dto.analytics }),
        },
      },
    );

    const wallet = this.config.get('ASAAS_PLATFORM_WALLET_ID', { infer: true });
    let charge;
    try {
      charge = await this.gateway.createCharge(apiKey, {
        method,
        customer: { name: customer.name, email: customer.email, document: customer.document, phone: customer.phone },
        valueCents: created.totalCents,
        dueDate: tomorrowInBrazil(now),
        description: `Pedido #${created.number} - ${store.name}`,
        reference: `${storeId}:${created.id}`,
        split: wallet ? { walletId: wallet, cents: created.platformFeeCents } : undefined,
      });
    } catch (err) {
      this.log.warn(`Loja ${storeId}, pedido #${created.number}: cobrança recusada (${(err as Error).message}).`);
      await this.orders
        .changeStatus(storeId, created.id, { status: 'canceled', note: 'Não foi possível gerar a cobrança.' })
        .catch((e) => this.log.error(`Pedido #${created.number} ficou pendente: ${(e as Error).message}`));
      throw this.payments.toHttp(err);
    }

    await this.orderModel.updateOne(
      { storeId, _id: created.id },
      {
        $set: {
          'payment.chargeId': charge.id,
          'payment.invoiceUrl': charge.invoiceUrl,
          ...(charge.pix && { 'payment.pixPayload': charge.pix.payload, 'payment.pixImage': charge.pix.image }),
        },
      },
    );
    return { id: created.id, number: created.number, token, method, invoiceUrl: charge.invoiceUrl };
  }

  /** Página do pedido do cliente (link com código). Pedido esperando pagamento é conferido no gateway. */
  async view(slug: string, orderId: string, token: string) {
    const store = await this.store(slug);
    const storeId = String(store._id);
    let order = await this.orderModel.findOne({ storeId, _id: orderId }).lean();
    if (!order || !sameToken(token, order.accessToken)) throw notFound('Pedido não encontrado.');
    if (order.status === 'pending' && order.payment.chargeId) {
      await this.sync(storeId, orderId).catch((err) => this.log.warn(`Pedido #${order!.number}: ${(err as Error).message}`));
      order = (await this.orderModel.findOne({ storeId, _id: orderId }).lean()) ?? order;
    }
    return this.publicView(order as Order, store);
  }

  /** Aviso do gateway sobre uma cobrança: confere na fonte antes de mudar o pedido. */
  async onChargeEvent(reference: string, chargeId: string) {
    const [storeId, orderId] = reference.split(':');
    if (!storeId || !orderId || !/^[a-f\d]{24}$/i.test(storeId) || !/^[a-f\d]{24}$/i.test(orderId)) return;
    const order = await this.orderModel.findOne({ storeId, _id: orderId }).select('status number payment.chargeId').lean();
    if (!order || order.payment.chargeId !== chargeId) return;
    if (order.status === 'pending') {
      await this.sync(storeId, orderId, { force: true });
      return;
    }
    // Pagamento ou estorno de um pedido que já saiu de "aguardando": o lojista precisa olhar.
    this.log.warn(`Loja ${storeId}, pedido #${order.number} (${order.status}): aviso de cobrança recebido, conferir no Asaas.`);
  }

  /**
   * Leva o pedido ao estado da cobrança: pago, cancelado (vencida ou apagada) ou,
   * passado o prazo, apaga a cobrança e cancela. Consultas seguidas são espaçadas.
   */
  async sync(storeId: string, orderId: string, opts: { force?: boolean; now?: Date } = {}) {
    const now = opts.now ?? new Date();
    const claim = await this.orderModel.updateOne(
      {
        storeId,
        _id: orderId,
        status: 'pending',
        'payment.chargeId': { $type: 'string' },
        ...(!opts.force && {
          $or: [{ 'payment.checkedAt': { $exists: false } }, { 'payment.checkedAt': { $lt: new Date(now.getTime() - SYNC_EVERY_MS) } }],
        }),
      },
      { $set: { 'payment.checkedAt': now } },
    );
    if (claim.matchedCount !== 1) return;
    const order = await this.orderModel.findOne({ storeId, _id: orderId }).lean();
    const store = await this.stores.findById(storeId).lean();
    if (!order?.payment.chargeId || !store) return;
    const apiKey = this.payments.apiKeyOf(store as Store);
    const chargeId = order.payment.chargeId;

    const status = await this.gateway.chargeStatus(apiKey, chargeId);
    if (status === 'paid') {
      await this.settle(() => this.orders.markPaid(storeId, orderId, { at: now }));
      return this.marketing.purchase(storeId, orderId);
    }
    if (status === 'expired' || status === 'refunded') return this.expire(storeId, orderId, 'O prazo para pagar acabou.');
    if (order.payment.expiresAt && order.payment.expiresAt < now) {
      try {
        await this.gateway.cancelCharge(apiKey, chargeId);
      } catch {
        // Pode ter sido paga agora mesmo: a próxima consulta confere.
        return;
      }
      return this.expire(storeId, orderId, 'O prazo para pagar acabou.');
    }
  }

  /** Pedidos vencidos de todas as lojas (exceção consciente ao filtro por loja). */
  async sweep(now = new Date()) {
    const due = await this.orderModel
      .find({ status: 'pending', 'payment.expiresAt': { $lt: now } })
      .setOptions({ crossTenant: true })
      .select('storeId')
      .limit(100)
      .lean();
    for (const o of due) {
      await this.sync(String(o.storeId), String(o._id), { force: true, now }).catch((err) =>
        this.log.warn(`Pedido ${String(o._id)}: ${(err as Error).message}`),
      );
    }
    return due.length;
  }

  private expire(storeId: string, orderId: string, note: string) {
    return this.settle(() => this.orders.changeStatus(storeId, orderId, { status: 'canceled', note }));
  }

  /** Outro caminho (aviso ou consulta) pode ter mudado o pedido antes: tudo bem. */
  private async settle(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (err) {
      if (err instanceof HttpException && err.getStatus() === 409) return;
      throw err;
    }
  }

  private publicView(o: Order, store: Store) {
    const pending = o.status === 'pending';
    return {
      id: String(o._id),
      number: o.number,
      status: o.status,
      placedAt: o.placedAt,
      store: { name: store.name, whatsapp: store.whatsapp ?? null, email: store.email ?? null },
      customer: { name: o.customer.name, email: o.customer.email },
      items: o.items.map((i) => ({
        id: String(i.productId),
        name: i.name,
        variantLabel: i.variantLabel,
        image: i.imageKey ? this.uploads.url(i.imageKey) : null,
        quantity: i.quantity,
        unitPriceCents: i.unitPriceCents,
        totalCents: i.totalCents,
      })),
      subtotalCents: o.subtotalCents,
      shippingCents: o.shippingCents,
      discountCents: o.discountCents,
      totalCents: o.totalCents,
      shipping: {
        carrier: o.shipping.carrier,
        service: o.shipping.service,
        deadlineDays: o.shipping.deadlineDays ?? null,
        trackingCode: o.shipping.trackingCode || null,
        address: o.shipping.address,
      },
      payment: {
        method: o.payment.method,
        paidAt: o.payment.paidAt ?? null,
        expiresAt: pending ? (o.payment.expiresAt ?? null) : null,
        invoiceUrl: pending && o.payment.method === 'card' ? (o.payment.invoiceUrl ?? null) : null,
        pix: pending && o.payment.pixPayload ? { payload: o.payment.pixPayload, image: o.payment.pixImage ?? '' } : null,
      },
    };
  }

  /** Loja no ar pelo endereço (usado também pelas assinaturas). */
  async storeBySlug(slug: string) {
    return this.store(slug);
  }

  /**
   * Opções de frete para os itens (o preço sempre sai da transportadora).
   * `subscription`: cotação de um produto de assinatura (que não entra na sacola).
   */
  async shippingFor(store: Store & { _id: unknown }, zip: string, items: { variantId: string; quantity: number }[], serviceId?: string, kind: 'cart' | 'subscription' = 'cart') {
    const parcels = await this.parcels(store, items, kind);
    return this.callShipping(() => this.shipping.quote(store.address!.zip!, zip, parcels, serviceId));
  }

  private async store(slug: string) {
    const store = await this.stores.findOne({ slug }).lean();
    if (!store || store.status === 'suspended') throw notFound('Loja não encontrada.');
    return store as Store & { _id: typeof store._id };
  }

  /** Por que a loja não vende online agora (ou null se pode). */
  private blocker(store: Store): string | null {
    if (!this.gateway.enabled() || !this.shipping.enabled()) return 'platform';
    if (store.payments?.state !== 'active' || store.payments.status?.general !== 'APPROVED') return 'payments';
    if (!store.address?.zip) return 'address';
    return null;
  }

  assertReady(store: Store) {
    if (this.blocker(store)) {
      throw apiError(409, 'CHECKOUT_UNAVAILABLE', 'Esta loja ainda não está recebendo pedidos online. Fale com a loja pelo WhatsApp ou e-mail.');
    }
  }

  /** Peso e medidas de cada item, do cadastro (ou a caixa padrão, se faltar). */
  private async parcels(store: Store & { _id: unknown }, items: { variantId: string; quantity: number }[], kind: 'cart' | 'subscription' = 'cart'): Promise<Parcel[]> {
    const storeId = store._id;
    const ids = [...new Set(items.map((i) => i.variantId))];
    const vs = await this.variants.find({ storeId, _id: { $in: ids.map((id) => oid(id)) }, active: { $ne: false } }).lean();
    const ps = await this.products
      .find({ storeId, _id: { $in: vs.map((v) => v.productId) }, status: 'active' })
      .select('_id subscription')
      .lean();
    if (kind === 'cart' && ps.some((p) => p.subscription)) {
      throw unprocessable('Produto de assinatura não entra na sacola: assine pela página do produto.', { items: 'Assinatura.' });
    }
    const activeProducts = new Set(ps.filter((p) => kind === 'cart' || p.subscription).map((p) => String(p._id)));
    const byId = new Map(vs.filter((v) => activeProducts.has(String(v.productId))).map((v) => [String(v._id), v]));
    const qty = new Map<string, number>();
    for (const i of items) qty.set(i.variantId, (qty.get(i.variantId) ?? 0) + i.quantity);

    return [...qty].map(([id, quantity]) => {
      const v = byId.get(id);
      if (!v) throw unprocessable('Um dos itens da sacola não está mais à venda. Volte à sacola para conferir.', { items: id });
      const d = v.dimensions;
      return {
        id,
        weightGrams: v.weightGrams || DEFAULT_PARCEL.weightGrams,
        lengthCm: d?.lengthCm || DEFAULT_PARCEL.lengthCm,
        widthCm: d?.widthCm || DEFAULT_PARCEL.widthCm,
        heightCm: d?.heightCm || DEFAULT_PARCEL.heightCm,
        unitValueCents: v.priceCents,
        quantity,
      };
    });
  }

  private async callShipping<T>(fn: () => Promise<T>) {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof ShippingError) {
        throw err.status === 422 ? unprocessable(err.message, { zip: err.message }) : apiError(err.status, 'SHIPPING', err.message);
      }
      throw err;
    }
  }
}

@Public()
@Controller('public/storefront/:slug')
export class CheckoutController {
  constructor(private readonly checkout: CheckoutService) {}

  @Get('checkout')
  info(@Param('slug', { schema: slugParam }) slug: string) {
    return this.checkout.info(slug);
  }

  @Post('shipping')
  @HttpCode(200)
  quote(@Param('slug', { schema: slugParam }) slug: string, @Body({ schema: quoteSchema }) dto: QuoteDto) {
    return this.checkout.quote(slug, dto);
  }

  @Post('checkout')
  place(
    @Param('slug', { schema: slugParam }) slug: string,
    @Body({ schema: checkoutSchema }) dto: CheckoutDto,
    @Headers(SESSION_HEADER) session?: string,
  ) {
    return this.checkout.place(slug, dto, session);
  }

  @Get('orders/:id')
  view(
    @Param('slug', { schema: slugParam }) slug: string,
    @Param('id', { schema: objectId }) id: string,
    @Query('t', { schema: tokenParam }) token: string,
  ) {
    return this.checkout.view(slug, id, token);
  }
}
