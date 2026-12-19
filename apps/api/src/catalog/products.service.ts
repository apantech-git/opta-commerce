import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Connection, Model, PipelineStage } from 'mongoose';
import { conflict, isDuplicateKey, notFound, unprocessable } from '../common/errors.js';
import { escapeRegex, oid, type Page, slugify } from '../common/schemas.js';
import { UploadsService } from '../uploads/uploads.service.js';
import { CategoriesService } from './categories.js';
import {
  PRODUCT_MODEL,
  type Product,
  STOCK_MOVEMENT_MODEL,
  type StockMovement,
  VARIANT_MODEL,
  type Variant,
} from './catalog.schemas.js';
import {
  type CreateProductDto,
  type ListProductsQuery,
  toVariantDto,
  type UpdateProductDto,
  type VariantInput,
} from './products.dto.js';

type Options = { name: string; values: string[] }[];

@Injectable()
export class ProductsService {
  constructor(
    @InjectModel(PRODUCT_MODEL) private readonly products: Model<Product>,
    @InjectModel(VARIANT_MODEL) private readonly variants: Model<Variant>,
    @InjectModel(STOCK_MOVEMENT_MODEL) private readonly movements: Model<StockMovement>,
    @InjectConnection() private readonly connection: Connection,
    private readonly categories: CategoriesService,
    private readonly uploads: UploadsService,
  ) {}

  // ---------- Lista ----------

  async list(storeId: string, q: ListProductsQuery): Promise<Page<unknown>> {
    const match: Record<string, unknown> = { storeId: oid(storeId) };
    if (q.status) match.status = q.status;
    else match.status = { $ne: 'archived' };
    if (q.categoryId) match.categoryIds = oid(q.categoryId);
    if (q.search) {
      const rx = new RegExp(escapeRegex(q.search), 'i');
      const bySku = await this.variants.distinct('productId', { storeId, sku: rx });
      match.$or = [{ name: rx }, { slug: rx }, { _id: { $in: bySku } }];
    }

    const sortField = q.sort.replace('-', '');
    const pipeline: PipelineStage[] = [
      { $match: match },
      {
        $lookup: {
          from: 'variants',
          let: { pid: '$_id' },
          pipeline: [
            { $match: { $expr: { $and: [{ $eq: ['$productId', '$$pid'] }, { $eq: ['$storeId', oid(storeId)] }] }, active: true } },
            {
              $project: {
                priceCents: 1,
                stock: 1,
                reserved: 1,
                minStock: 1,
                low: {
                  $and: [
                    { $gt: ['$minStock', 0] },
                    { $lte: [{ $subtract: ['$stock', '$reserved'] }, '$minStock'] },
                  ],
                },
              },
            },
          ],
          as: 'v',
        },
      },
      {
        $addFields: {
          minPrice: { $min: '$v.priceCents' },
          maxPrice: { $max: '$v.priceCents' },
          stockTotal: { $sum: '$v.stock' },
          variantsCount: { $size: '$v' },
          lowStock: { $anyElementTrue: [{ $ifNull: ['$v.low', []] }] },
        },
      },
      ...(q.lowStock !== undefined ? [{ $match: { lowStock: q.lowStock } }] : []),
      { $sort: { [sortField]: q.sort.startsWith('-') ? -1 : 1, _id: 1 } },
      {
        $facet: {
          items: [{ $skip: (q.page - 1) * q.limit }, { $limit: q.limit }, { $project: { v: 0, description: 0 } }],
          total: [{ $count: 'n' }],
        },
      },
    ];

    const [res] = await this.products.aggregate<{ items: AggProduct[]; total: { n: number }[] }>(pipeline);
    return {
      items: res.items.map((p) => ({
        id: String(p._id),
        name: p.name,
        slug: p.slug,
        status: p.status,
        featured: p.featured,
        subscription: !!p.subscription,
        cover: p.images[0] ? this.uploads.url(p.images[0].key) : null,
        priceRange: { minCents: p.minPrice ?? 0, maxCents: p.maxPrice ?? 0 },
        stockTotal: p.stockTotal,
        variantsCount: p.variantsCount,
        lowStock: p.lowStock,
        updatedAt: p.updatedAt,
      })),
      total: res.total[0]?.n ?? 0,
      page: q.page,
      limit: q.limit,
    };
  }

  // ---------- Detalhe ----------

  async get(storeId: string, id: string) {
    const product = await this.products.findOne({ storeId, _id: id }).lean();
    if (!product) throw notFound('Produto não encontrado.');
    const variants = await this.variants.find({ storeId, productId: product._id }).sort({ position: 1 }).lean();
    return this.toDto(product as Product, variants as Variant[]);
  }

  // ---------- Criação ----------

  async create(storeId: string, userId: string, dto: CreateProductDto) {
    validateVariants(dto.options, dto.variants);
    await this.categories.assertAll(storeId, dto.categoryIds);
    const images = await this.resolveImages(storeId, dto.images);
    const slug = await this.uniqueSlug(storeId, dto.slug ?? slugify(dto.name), !!dto.slug);

    let productId = '';
    await this.withDuplicateCheck(() =>
      this.connection.transaction(async (session) => {
        const [product] = await this.products.create(
          [
            {
              storeId: oid(storeId),
              name: dto.name,
              slug,
              description: dto.description,
              status: dto.status,
              categoryIds: dto.categoryIds.map(oid),
              images,
              options: dto.options,
              featured: dto.featured,
              subscription: dto.subscription,
              seo: dto.seo,
            },
          ],
          { session },
        );
        productId = String(product._id);
        for (const [i, v] of dto.variants.entries()) {
          await this.createVariant(storeId, productId, userId, v, i, session);
        }
      }),
    );
    return this.get(storeId, productId);
  }

  // ---------- Edição ----------

  async update(storeId: string, id: string, userId: string, dto: UpdateProductDto) {
    const current = await this.products.findOne({ storeId, _id: id }).lean();
    if (!current) throw notFound('Produto não encontrado.');

    const options = dto.options ?? (current.options as Options);
    if (dto.options && !dto.variants) {
      throw unprocessable('Ao mudar as opções, envie também as variações.', { variants: 'Obrigatório.' });
    }
    if (dto.variants) validateVariants(options, dto.variants);
    if (dto.categoryIds) await this.categories.assertAll(storeId, dto.categoryIds);

    const set: Record<string, unknown> = {};
    for (const key of ['name', 'description', 'status', 'featured', 'subscription', 'seo', 'options'] as const) {
      if (dto[key] !== undefined) set[key] = dto[key];
    }
    if (dto.categoryIds) set.categoryIds = dto.categoryIds.map(oid);
    if (dto.images) set.images = await this.resolveImages(storeId, dto.images);
    if (dto.slug && dto.slug !== current.slug) set.slug = await this.uniqueSlug(storeId, dto.slug, true, id);

    await this.withDuplicateCheck(() =>
      this.connection.transaction(async (session) => {
        if (Object.keys(set).length) {
          await this.products.updateOne({ storeId, _id: id }, { $set: set }, { session });
        }
        if (dto.variants) await this.syncVariants(storeId, id, userId, dto.variants, session);
      }),
    );
    return this.get(storeId, id);
  }

  /** Arquiva: some da loja e da lista, mas fica no banco (pedidos antigos apontam para ele). */
  async archive(storeId: string, id: string) {
    const res = await this.products.updateOne({ storeId, _id: id }, { $set: { status: 'archived' } });
    if (res.matchedCount === 0) throw notFound('Produto não encontrado.');
  }

  // ---------- Internos ----------

  private async syncVariants(storeId: string, productId: string, userId: string, input: VariantInput[], session: ClientSession) {
    const existing = await this.variants.find({ storeId, productId }).session(session).lean();
    const existingIds = new Set(existing.map((v) => String(v._id)));
    const keep = new Set<string>();

    for (const [i, v] of input.entries()) {
      if (v.id) {
        if (!existingIds.has(v.id)) {
          throw unprocessable('Uma das variações não pertence a este produto.', { [`variants.${i}.id`]: 'Inválido.' });
        }
        keep.add(v.id);
        // O saldo não muda por aqui: só pelo estoque, para ficar no histórico.
        await this.variants.updateOne(
          { storeId, _id: v.id },
          {
            $set: {
              sku: v.sku ?? undefined,
              options: v.options,
              priceCents: v.priceCents,
              compareAtPriceCents: v.compareAtPriceCents ?? null,
              weightGrams: v.weightGrams ?? null,
              dimensions: v.dimensions ?? undefined,
              minStock: v.minStock ?? 0,
              active: v.active ?? true,
              position: i,
            },
          },
          { session },
        );
      } else {
        await this.createVariant(storeId, productId, userId, v, i, session);
      }
    }

    const dropped = [...existingIds].filter((vid) => !keep.has(vid));
    if (dropped.length) {
      await this.variants.updateMany({ storeId, _id: { $in: dropped } }, { $set: { active: false } }, { session });
    }
  }

  private async createVariant(
    storeId: string,
    productId: string,
    userId: string,
    v: VariantInput,
    position: number,
    session: ClientSession,
  ) {
    const stock = v.stock ?? 0;
    const [variant] = await this.variants.create(
      [
        {
          storeId: oid(storeId),
          productId: oid(productId),
          sku: v.sku ?? undefined,
          options: v.options,
          priceCents: v.priceCents,
          compareAtPriceCents: v.compareAtPriceCents ?? null,
          weightGrams: v.weightGrams ?? null,
          dimensions: v.dimensions ?? undefined,
          stock,
          minStock: v.minStock ?? 0,
          active: v.active ?? true,
          position,
        },
      ],
      { session },
    );
    if (stock > 0) {
      await this.movements.create(
        [
          {
            storeId: oid(storeId),
            variantId: variant._id,
            productId: oid(productId),
            type: 'initial',
            delta: stock,
            balanceAfter: stock,
            reason: null,
            note: 'Saldo inicial no cadastro',
            userId: oid(userId),
          },
        ],
        { session },
      );
    }
  }

  private async resolveImages(storeId: string, images: { id: string; alt: string }[]) {
    const docs = await this.uploads.resolve(
      storeId,
      images.map((i) => i.id),
    );
    return docs.map((d, i) => ({ imageId: d._id, key: d.key, alt: images[i].alt }));
  }

  /** Slug livre na loja. Gerado do nome: acrescenta -2, -3...; escolhido pelo usuário: erro se em uso. */
  private async uniqueSlug(storeId: string, base: string, explicit: boolean, excludeId?: string) {
    const root = base || 'produto';
    for (let n = 1; n < 50; n++) {
      const candidate = n === 1 ? root : `${root}-${n}`;
      const taken = await this.products.exists({
        storeId,
        slug: candidate,
        ...(excludeId && { _id: { $ne: excludeId } }),
      });
      if (!taken) return candidate;
      if (explicit) throw conflict('SLUG_TAKEN', 'Já existe um produto com esse endereço.', { slug: 'Já em uso.' });
    }
    throw conflict('SLUG_TAKEN', 'Não foi possível gerar um endereço para o produto.');
  }

  private async withDuplicateCheck(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (err) {
      if (isDuplicateKey(err)) {
        if ('sku' in (err.keyPattern ?? {})) {
          throw conflict('SKU_TAKEN', 'Esse SKU já está em uso em outro produto.', { sku: 'Já em uso.' });
        }
        throw conflict('SLUG_TAKEN', 'Já existe um produto com esse endereço.', { slug: 'Já em uso.' });
      }
      throw err;
    }
  }

  private toDto(p: Product, variants: Variant[]) {
    return {
      id: String(p._id),
      name: p.name,
      slug: p.slug,
      description: p.description,
      status: p.status,
      featured: p.featured,
      subscription: !!p.subscription,
      categoryIds: p.categoryIds.map(String),
      images: p.images.map((img) => ({ id: String(img.imageId), url: this.uploads.url(img.key), alt: img.alt })),
      options: p.options,
      seo: p.seo ?? {},
      variants: variants.map(toVariantDto),
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    };
  }
}

type AggProduct = Product & {
  minPrice?: number;
  maxPrice?: number;
  stockTotal: number;
  variantsCount: number;
  lowStock: boolean;
};

/**
 * As variações batem com as opções do produto: cada uma tem exatamente um
 * valor válido por opção, sem repetir combinação. Produto sem opções tem uma
 * única variação, sem opções.
 */
export function validateVariants(options: Options, variants: VariantInput[]) {
  const active = variants.filter((v) => v.active !== false);
  if (options.length === 0) {
    if (active.length !== 1 || Object.keys(active[0]?.options ?? {}).length > 0) {
      throw unprocessable('Produto sem opções tem uma única variação.', { variants: 'Envie uma só variação, sem opções.' });
    }
    return;
  }
  const names = new Set(options.map((o) => o.name));
  if (names.size !== options.length) {
    throw unprocessable('Há opções com o mesmo nome.', { options: 'Nomes repetidos.' });
  }
  const seen = new Set<string>();
  variants.forEach((v, i) => {
    const keys = Object.keys(v.options);
    const valid =
      keys.length === options.length &&
      options.every((o) => o.values.includes(v.options[o.name] ?? '\u0000'));
    if (!valid) {
      throw unprocessable('A variação não combina com as opções do produto.', {
        [`variants.${i}.options`]: `Informe um valor para: ${options.map((o) => o.name).join(', ')}.`,
      });
    }
    if (v.active === false) return;
    const combo = options.map((o) => v.options[o.name]).join('\u0001');
    if (seen.has(combo)) {
      throw unprocessable('Há duas variações com a mesma combinação.', { [`variants.${i}.options`]: 'Repetida.' });
    }
    seen.add(combo);
  });
}
