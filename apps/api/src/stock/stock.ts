import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Body, Controller, Get, Injectable, Param, Patch, Post, Query } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import type { Connection, Model, PipelineStage } from 'mongoose';
import { z } from 'zod';
import {
  MOVEMENT_REASONS,
  PRODUCT_MODEL,
  type Product,
  STOCK_MOVEMENT_MODEL,
  type StockMovement,
  VARIANT_MODEL,
  type Variant,
} from '../catalog/catalog.schemas.js';
import { isLow, toVariantDto } from '../catalog/products.dto.js';
import type { AuthUser } from '../common/auth-user.js';
import { conflict, notFound } from '../common/errors.js';
import { escapeRegex, objectId, oid, type Page, pageQuery } from '../common/schemas.js';
import { StorePolicy } from '../common/store.policy.js';
import { UploadsService } from '../uploads/uploads.service.js';
import { USER_MODEL, type User } from '../users/user.schema.js';

export const adjustmentSchema = z
  .object({
    variantId: objectId,
    /** `in` entrada, `out` saída, `set` contagem (define o saldo). */
    type: z.enum(['in', 'out', 'set']),
    quantity: z.number().int().min(0).max(1_000_000),
    reason: z.enum(MOVEMENT_REASONS),
    note: z.string().trim().max(300).default(''),
  })
  .refine((a) => a.type === 'set' || a.quantity > 0, {
    message: 'Informe uma quantidade maior que zero.',
    path: ['quantity'],
  });
type AdjustmentDto = z.infer<typeof adjustmentSchema>;

const listQuery = pageQuery.extend({
  search: z.string().trim().max(100).optional(),
  low: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
const movementsQuery = pageQuery.extend({ variantId: objectId.optional() });
const minStockSchema = z.object({ minStock: z.number().int().min(0).max(1_000_000) });

const label = (v: Variant) => {
  const opts = v.options instanceof Map ? [...v.options.values()] : Object.values(v.options ?? {});
  return opts.length ? opts.join(' / ') : 'Única';
};

@Injectable()
export class StockService {
  constructor(
    @InjectModel(VARIANT_MODEL) private readonly variants: Model<Variant>,
    @InjectModel(PRODUCT_MODEL) private readonly products: Model<Product>,
    @InjectModel(STOCK_MOVEMENT_MODEL) private readonly movements: Model<StockMovement>,
    @InjectModel(USER_MODEL) private readonly users: Model<User>,
    @InjectConnection() private readonly connection: Connection,
    private readonly uploads: UploadsService,
  ) {}

  /** Saldo por variação, com busca por produto ou SKU e filtro de estoque baixo. */
  async list(storeId: string, q: z.infer<typeof listQuery>): Promise<Page<unknown>> {
    const sid = oid(storeId);
    const pipeline: PipelineStage[] = [
      { $match: { storeId: sid, active: true } },
      {
        $lookup: {
          from: 'products',
          let: { pid: '$productId' },
          pipeline: [
            { $match: { $expr: { $and: [{ $eq: ['$_id', '$$pid'] }, { $eq: ['$storeId', sid] }] } } },
            { $project: { name: 1, status: 1, images: { $slice: ['$images', 1] } } },
          ],
          as: 'p',
        },
      },
      { $unwind: '$p' },
      { $match: { 'p.status': { $ne: 'archived' } } },
    ];
    if (q.search) {
      const rx = new RegExp(escapeRegex(q.search), 'i');
      pipeline.push({ $match: { $or: [{ 'p.name': rx }, { sku: rx }] } });
    }
    if (q.low !== undefined) {
      const low = {
        $and: [{ $gt: ['$minStock', 0] }, { $lte: [{ $subtract: ['$stock', '$reserved'] }, '$minStock'] }],
      };
      pipeline.push({ $match: { $expr: q.low ? low : { $not: [low] } } });
    }
    pipeline.push(
      { $sort: { 'p.name': 1, position: 1 } },
      {
        $facet: {
          items: [{ $skip: (q.page - 1) * q.limit }, { $limit: q.limit }],
          total: [{ $count: 'n' }],
        },
      },
    );
    const [res] = await this.variants.aggregate<{ items: (Variant & { p: Product })[]; total: { n: number }[] }>(pipeline);
    return {
      items: res.items.map((v) => ({
        variantId: String(v._id),
        productId: String(v.productId),
        productName: v.p.name,
        cover: v.p.images?.[0] ? this.uploads.url(v.p.images[0].key) : null,
        variantLabel: label(v),
        sku: v.sku ?? null,
        stock: v.stock,
        reserved: v.reserved,
        available: v.stock - v.reserved,
        minStock: v.minStock ?? 0,
        lowStock: isLow(v),
      })),
      total: res.total[0]?.n ?? 0,
      page: q.page,
      limit: q.limit,
    };
  }

  /**
   * Ajuste manual, atômico e com histórico. A saída só acontece se o saldo
   * disponível (físico menos reservado) cobrir a quantidade: nunca negativo.
   */
  async adjust(storeId: string, userId: string, dto: AdjustmentDto) {
    let result: Variant | null = null;
    await this.connection.transaction(async (session) => {
      const filter = { storeId, _id: dto.variantId };
      let updated: Variant | null;
      let delta: number;

      if (dto.type === 'in') {
        delta = dto.quantity;
        updated = await this.variants.findOneAndUpdate(filter, { $inc: { stock: delta } }, { returnDocument: 'after', session }).lean();
        if (!updated) throw notFound('Variação não encontrada.');
      } else if (dto.type === 'out') {
        delta = -dto.quantity;
        updated = await this.variants
          .findOneAndUpdate(
            { ...filter, $expr: { $gte: [{ $subtract: ['$stock', '$reserved'] }, dto.quantity] } },
            { $inc: { stock: delta } },
            { returnDocument: 'after', session },
          )
          .lean();
        if (!updated) {
          const exists = await this.variants.findOne(filter).session(session).lean();
          if (!exists) throw notFound('Variação não encontrada.');
          throw conflict(
            'INSUFFICIENT_STOCK',
            `Saldo insuficiente: há ${exists.stock - exists.reserved} disponível(is).`,
            { quantity: 'Maior que o disponível.' },
          );
        }
      } else {
        const current = await this.variants.findOne(filter).session(session).lean();
        if (!current) throw notFound('Variação não encontrada.');
        if (dto.quantity < current.reserved) {
          throw conflict('BELOW_RESERVED', `Há ${current.reserved} unidade(s) reservada(s) em pedidos.`, {
            quantity: `Mínimo ${current.reserved}.`,
          });
        }
        delta = dto.quantity - current.stock;
        // Só grava se ninguém mexeu no saldo desde a leitura.
        updated = await this.variants
          .findOneAndUpdate({ ...filter, stock: current.stock }, { $set: { stock: dto.quantity } }, { returnDocument: 'after', session })
          .lean();
        if (!updated) throw conflict('STOCK_CHANGED', 'O saldo mudou enquanto você ajustava. Tente de novo.');
      }

      await this.movements.create(
        [
          {
            storeId: oid(storeId),
            variantId: updated._id,
            productId: updated.productId,
            type: dto.type,
            delta,
            balanceAfter: updated.stock,
            reason: dto.reason,
            note: dto.note,
            userId: oid(userId),
          },
        ],
        { session },
      );
      result = updated as Variant;
    });
    return toVariantDto(result!);
  }

  /**
   * Números do topo do estoque: unidades, valor de venda parado, variações
   * com estoque baixo e esgotadas (só produtos não arquivados).
   */
  async summary(storeId: string) {
    const sid = oid(storeId);
    const [res] = await this.variants.aggregate<{
      variants: number;
      units: number;
      reserved: number;
      valueCents: number;
      low: number;
      out: number;
    }>([
      { $match: { storeId: sid, active: true } },
      {
        $lookup: {
          from: 'products',
          let: { pid: '$productId' },
          pipeline: [
            { $match: { $expr: { $and: [{ $eq: ['$_id', '$$pid'] }, { $eq: ['$storeId', sid] }] } } },
            { $project: { status: 1 } },
          ],
          as: 'p',
        },
      },
      { $unwind: '$p' },
      { $match: { 'p.status': { $ne: 'archived' } } },
      { $set: { available: { $subtract: ['$stock', '$reserved'] } } },
      {
        $group: {
          _id: null,
          variants: { $sum: 1 },
          units: { $sum: '$stock' },
          reserved: { $sum: '$reserved' },
          valueCents: { $sum: { $multiply: ['$available', '$priceCents'] } },
          out: { $sum: { $cond: [{ $lte: ['$available', 0] }, 1, 0] } },
          low: {
            $sum: {
              $cond: [
                { $and: [{ $gt: ['$minStock', 0] }, { $gt: ['$available', 0] }, { $lte: ['$available', '$minStock'] }] },
                1,
                0,
              ],
            },
          },
        },
      },
    ]);
    return res ? { variants: res.variants, units: res.units, reserved: res.reserved, valueCents: res.valueCents, low: res.low, out: res.out } : { variants: 0, units: 0, reserved: 0, valueCents: 0, low: 0, out: 0 };
  }

  async setMinStock(storeId: string, variantId: string, minStock: number) {
    const v = await this.variants
      .findOneAndUpdate({ storeId, _id: variantId }, { $set: { minStock } }, { returnDocument: 'after' })
      .lean();
    if (!v) throw notFound('Variação não encontrada.');
    return toVariantDto(v as Variant);
  }

  async history(storeId: string, q: z.infer<typeof movementsQuery>): Promise<Page<unknown>> {
    const filter: Record<string, unknown> = { storeId };
    if (q.variantId) filter.variantId = q.variantId;
    const [items, total] = await Promise.all([
      this.movements
        .find(filter)
        .sort({ at: -1, _id: -1 })
        .skip((q.page - 1) * q.limit)
        .limit(q.limit)
        .lean(),
      this.movements.countDocuments(filter),
    ]);
    const userIds = [...new Set(items.map((m) => m.userId).filter(Boolean).map(String))];
    const variantIds = [...new Set(items.map((m) => String(m.variantId)))];
    const productIds = [...new Set(items.map((m) => String(m.productId)))];
    const [users, variants, products] = await Promise.all([
      this.users.find({ _id: { $in: userIds } }).select('name').lean(),
      this.variants.find({ storeId, _id: { $in: variantIds } }).select('options').lean(),
      this.products.find({ storeId, _id: { $in: productIds } }).select('name').lean(),
    ]);
    const names = new Map(users.map((u) => [String(u._id), u.name]));
    const variantLabels = new Map(variants.map((v) => [String(v._id), label(v as Variant)]));
    const productNames = new Map(products.map((p) => [String(p._id), p.name]));
    return {
      items: items.map((m) => ({
        id: String(m._id),
        at: m.at,
        variantId: String(m.variantId),
        productId: String(m.productId),
        productName: productNames.get(String(m.productId)) ?? '',
        variantLabel: variantLabels.get(String(m.variantId)) ?? '',
        type: m.type,
        delta: m.delta,
        balanceAfter: m.balanceAfter,
        reason: m.reason,
        note: m.note,
        user: m.userId ? { id: String(m.userId), name: names.get(String(m.userId)) ?? '' } : null,
        orderId: m.orderId ? String(m.orderId) : null,
      })),
      total,
      page: q.page,
      limit: q.limit,
    };
  }
}

@Controller('stock')
export class StockController {
  constructor(private readonly stock: StockService) {}

  @Get()
  @Can(StorePolicy, 'operate')
  list(@CurrentUser() user: AuthUser, @Query({ schema: listQuery }) q: z.infer<typeof listQuery>) {
    return this.stock.list(user.storeId, q);
  }

  @Get('summary')
  @Can(StorePolicy, 'operate')
  summary(@CurrentUser() user: AuthUser) {
    return this.stock.summary(user.storeId);
  }

  @Post('adjustments')
  @Can(StorePolicy, 'operate')
  adjust(@CurrentUser() user: AuthUser, @Body({ schema: adjustmentSchema }) dto: AdjustmentDto) {
    return this.stock.adjust(user.storeId, user.id, dto);
  }

  @Get('movements')
  @Can(StorePolicy, 'operate')
  movements(@CurrentUser() user: AuthUser, @Query({ schema: movementsQuery }) q: z.infer<typeof movementsQuery>) {
    return this.stock.history(user.storeId, q);
  }

  @Patch(':variantId')
  @Can(StorePolicy, 'operate')
  setMin(
    @CurrentUser() user: AuthUser,
    @Param('variantId', { schema: objectId }) variantId: string,
    @Body({ schema: minStockSchema }) dto: z.infer<typeof minStockSchema>,
  ) {
    return this.stock.setMinStock(user.storeId, variantId, dto.minStock);
  }
}
