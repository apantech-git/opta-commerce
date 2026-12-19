import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Body, Controller, Get, Injectable, Logger, Put } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { z } from 'zod';
import type { AuthUser } from '../common/auth-user.js';
import { notFound } from '../common/errors.js';
import { StorePolicy } from '../common/store.policy.js';
import type { Env } from '../config/env.js';
import { ORDER_MODEL, type Order } from '../orders/orders.schemas.js';
import { SecretBox } from '../payments/secret-box.js';
import { STORE_MODEL, type Store } from '../stores/store.schema.js';

/** Envia eventos ao Google Analytics pelo Measurement Protocol (trocável nos testes). */
export abstract class GaCollector {
  abstract send(measurementId: string, apiSecret: string, body: unknown): Promise<void>;
}

@Injectable()
export class HttpGaCollector extends GaCollector {
  async send(measurementId: string, apiSecret: string, body: unknown) {
    const url = `https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(measurementId)}&api_secret=${encodeURIComponent(apiSecret)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Google Analytics respondeu ${res.status}`);
  }
}

/** Campo que o lojista pode apagar: vazio ou `null` viram `null`. */
const clearable = <T extends z.ZodType>(schema: T) => z.union([z.null(), z.literal('').transform(() => null), schema]);

export const marketingSchema = z.object({
  ga4Id: clearable(
    z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^G-[A-Z0-9]{4,15}$/, 'O ID de medição começa com G- (ex.: G-AB12CD34EF).'),
  ).optional(),
  /** Chave secreta do Measurement Protocol. `undefined`: mantém a guardada. */
  ga4Secret: clearable(
    z
      .string()
      .trim()
      .regex(/^[\w-]{10,64}$/, 'Copie a chave secreta inteira, como aparece no Google Analytics.'),
  ).optional(),
  metaPixelId: clearable(
    z
      .string()
      .trim()
      .regex(/^\d{10,20}$/, 'O ID do pixel tem só números (ex.: 123456789012345).'),
  ).optional(),
});
export type MarketingDto = z.infer<typeof marketingSchema>;

/**
 * Integrações de medição da loja virtual: Google Analytics 4 e Pixel da Meta.
 * A página da loja manda os eventos de navegação; a compra vai ao Google pela
 * API quando o pagamento é confirmado (o Pix é pago fora da página).
 */
@Injectable()
export class MarketingService {
  private readonly log = new Logger('Marketing');
  private readonly box: SecretBox;

  constructor(
    @InjectModel(STORE_MODEL) private readonly stores: Model<Store>,
    @InjectModel(ORDER_MODEL) private readonly orders: Model<Order>,
    private readonly ga: GaCollector,
    config: ConfigService<Env, true>,
  ) {
    this.box = new SecretBox(config.get('PAYMENTS_SECRET', { infer: true }), config.get('JWT_SECRET', { infer: true }), 'opta-marketing-v1');
  }

  async get(storeId: string) {
    const store = await this.stores.findById(storeId).select('marketing').lean();
    if (!store) throw notFound('Loja não encontrada.');
    return this.view(store as Store);
  }

  async save(storeId: string, dto: MarketingDto) {
    const set: Record<string, string> = {};
    const unset: Record<string, 1> = {};
    if (dto.ga4Id === null) unset['marketing.ga4Id'] = unset['marketing.ga4SecretSealed'] = 1;
    else if (dto.ga4Id) set['marketing.ga4Id'] = dto.ga4Id;
    if (dto.ga4Id !== null) {
      if (dto.ga4Secret === null) unset['marketing.ga4SecretSealed'] = 1;
      else if (dto.ga4Secret) set['marketing.ga4SecretSealed'] = this.box.seal(dto.ga4Secret);
    }
    if (dto.metaPixelId === null) unset['marketing.metaPixelId'] = 1;
    else if (dto.metaPixelId) set['marketing.metaPixelId'] = dto.metaPixelId;
    const store = await this.stores.findByIdAndUpdate(storeId, { $set: set, $unset: unset }, { returnDocument: 'after' }).select('marketing').lean();
    if (!store) throw notFound('Loja não encontrada.');
    // Sem o ID do Google, a chave sozinha não serve: sai também.
    if (!store.marketing?.ga4Id && store.marketing?.ga4SecretSealed) {
      await this.stores.updateOne({ _id: storeId }, { $unset: { 'marketing.ga4SecretSealed': 1 } });
      store.marketing.ga4SecretSealed = undefined;
    }
    return this.view(store as Store);
  }

  /**
   * Pedido pago: manda a compra ao Google Analytics, uma vez só, se a loja tem a
   * chave do Measurement Protocol e o cliente aceitou os cookies no checkout.
   * Nunca falha a confirmação do pagamento: erros só vão para o log.
   */
  async purchase(storeId: string, orderId: string) {
    try {
      const store = await this.stores.findById(storeId).select('marketing').lean();
      const m = store?.marketing;
      if (!m?.ga4Id || !m.ga4SecretSealed) return;
      const order = await this.orders
        .findOneAndUpdate(
          { storeId, _id: orderId, status: { $ne: 'pending' }, 'analytics.gaClientId': { $type: 'string' }, 'analytics.sentAt': { $exists: false } },
          { $set: { 'analytics.sentAt': new Date() } },
          { returnDocument: 'after' },
        )
        .lean();
      if (!order?.analytics?.gaClientId) return;
      const paidAt = order.payment.paidAt ?? new Date();
      await this.ga.send(m.ga4Id, this.box.open(m.ga4SecretSealed), {
        client_id: order.analytics.gaClientId,
        // O Google aceita eventos de até 72 horas atrás.
        timestamp_micros: Math.max(paidAt.getTime(), Date.now() - 71 * 3600_000) * 1000,
        events: [
          {
            name: 'purchase',
            params: {
              transaction_id: String(order.number),
              currency: 'BRL',
              value: order.totalCents / 100,
              shipping: order.shippingCents / 100,
              ...(order.couponCode && { coupon: order.couponCode }),
              ...(order.analytics.gaSessionId && { session_id: order.analytics.gaSessionId }),
              engagement_time_msec: 1,
              items: order.items.map((i) => ({
                item_id: String(i.productId),
                item_name: i.name,
                ...(i.variantLabel && { item_variant: i.variantLabel }),
                price: i.unitPriceCents / 100,
                quantity: i.quantity,
              })),
            },
          },
        ],
      });
    } catch (err) {
      this.log.warn(`Loja ${storeId}, pedido ${orderId}: compra não enviada ao Google Analytics (${(err as Error).message}).`);
    }
  }

  private view(store: Store) {
    const m = store.marketing;
    return { ga4Id: m?.ga4Id ?? null, ga4SecretSet: !!m?.ga4SecretSealed, metaPixelId: m?.metaPixelId ?? null };
  }
}

@Controller('store/marketing')
export class MarketingController {
  constructor(private readonly marketing: MarketingService) {}

  @Get()
  @Can(StorePolicy, 'manage')
  get(@CurrentUser() user: AuthUser) {
    return this.marketing.get(user.storeId);
  }

  @Put()
  @Can(StorePolicy, 'manage')
  save(@CurrentUser() user: AuthUser, @Body({ schema: marketingSchema }) dto: MarketingDto) {
    return this.marketing.save(user.storeId, dto);
  }
}
