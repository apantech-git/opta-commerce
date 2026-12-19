import { Public } from '@nestjs/authentication';
import { Body, Controller, Get, HttpCode, Injectable, Param, Post, Query } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model, PipelineStage, Types } from 'mongoose';
import { STORE_DOMAIN } from '@opta/shared';
import { z } from 'zod';
import {
  CATEGORY_MODEL,
  type Category,
  PRODUCT_MODEL,
  type Product,
  VARIANT_MODEL,
  type Variant,
} from '../catalog/catalog.schemas.js';
import { notFound } from '../common/errors.js';
import { escapeRegex, objectId, oid } from '../common/schemas.js';
import { UploadsService } from '../uploads/uploads.service.js';
import { AppearanceService } from './appearance.js';
import { STORE_MODEL, type Store } from './store.schema.js';

/** Quanto a loja mostra de estoque: o suficiente para limitar a quantidade, sem expor o saldo real. */
const MAX_SHOWN_STOCK = 50;
const PAGE_SIZE = 24;

export const catalogQuery = z.object({
  category: z.string().trim().toLowerCase().max(80).optional(),
  q: z.string().trim().max(80).optional(),
  sort: z.enum(['featured', 'price-asc', 'price-desc', 'newest']).default('featured'),
  page: z.coerce.number().int().min(1).max(500).default(1),
});
export type CatalogQuery = z.infer<typeof catalogQuery>;

export const cartSchema = z.object({
  items: z
    .array(z.object({ variantId: objectId, quantity: z.number().int().min(1).max(999) }))
    .max(50, 'A sacola aceita até 50 itens diferentes.'),
});
export type CartDto = z.infer<typeof cartSchema>;

type VariantLite = Pick<Variant, 'priceCents' | 'compareAtPriceCents' | 'stock' | 'reserved'> & { _id: Types.ObjectId };
type ProductLite = Pick<Product, 'name' | 'slug' | 'images' | 'options' | 'categoryIds' | 'featured' | 'subscription'> & { _id: Types.ObjectId };

const available = (v: { stock: number; reserved?: number | null }) => Math.max(0, v.stock - (v.reserved ?? 0));
const optionsOf = (v: { options?: unknown }) =>
  (v.options instanceof Map ? Object.fromEntries(v.options) : (v.options ?? {})) as Record<string, string>;
const slugParam = z.string().trim().toLowerCase().max(120);

/**
 * A loja virtual, para o público: página inicial, catálogo, página do produto e
 * o preço da sacola. Tudo é lido pela loja do endereço (slug); só produtos
 * ativos aparecem, e preços e estoque vêm sempre daqui, nunca do navegador.
 */
@Injectable()
export class StorefrontService {
  constructor(
    @InjectModel(STORE_MODEL) private readonly stores: Model<Store>,
    @InjectModel(PRODUCT_MODEL) private readonly products: Model<Product>,
    @InjectModel(VARIANT_MODEL) private readonly variants: Model<Variant>,
    @InjectModel(CATEGORY_MODEL) private readonly categories: Model<Category>,
    private readonly uploads: UploadsService,
    private readonly appearance: AppearanceService,
  ) {}

  /** Endereço antigo: para onde a loja foi (o endereço atual dela). */
  async movedTo(slug: string) {
    const store = await this.stores.findOne({ previousSlugs: slug }).select('slug').lean();
    if (!store) throw notFound('Loja não encontrada.');
    return { slug: store.slug };
  }

  /**
   * Para o Caddy, antes de pedir o certificado HTTPS de um endereço novo: só
   * `<loja>.serv.optacommerce.com.br` de loja que existe (ou existiu, para redirecionar).
   */
  async knowsHost(domain: string) {
    const suffix = `.${STORE_DOMAIN}`;
    const host = domain.trim().toLowerCase();
    const slug = host.endsWith(suffix) ? host.slice(0, -suffix.length) : '';
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return false;
    return !!(await this.stores.exists({ $or: [{ slug }, { previousSlugs: slug }] }));
  }

  private async store(slug: string) {
    const store = await this.stores.findOne({ slug }).lean();
    if (!store || store.status === 'suspended') throw notFound('Loja não encontrada.');
    return store;
  }

  /** O que toda página da loja precisa: dados da loja, aparência e categorias com produtos. */
  async shell(slug: string) {
    const store = await this.store(slug);
    const storeId = store._id;
    const counts = await this.products.aggregate<{ _id: Types.ObjectId; count: number; key: string | null }>([
      { $match: { storeId, status: 'active' } },
      { $sort: { featured: -1, createdAt: -1 } },
      { $unwind: '$categoryIds' },
      { $group: { _id: '$categoryIds', count: { $sum: 1 }, key: { $first: { $arrayElemAt: ['$images.key', 0] } } } },
    ]);
    const byId = new Map(counts.map((c) => [String(c._id), c]));
    const cats = await this.categories.find({ storeId, parentId: null }).sort({ position: 1, name: 1 }).lean();
    const categories = cats
      .map((c) => {
        const n = byId.get(String(c._id));
        return { id: String(c._id), name: c.name, slug: c.slug, count: n?.count ?? 0, image: n?.key ? this.uploads.url(n.key) : null };
      })
      .filter((c) => c.count > 0);
    const { saved: _saved, ...appearance } = this.appearance.resolve(store.appearance);
    return {
      storeId,
      shell: {
        store: { name: store.name, slug: store.slug, whatsapp: store.whatsapp ?? null, email: store.email ?? null },
        /** Medição na loja (só os IDs públicos). `serverPurchase`: a compra vai ao Google pela API, não pela página. */
        tracking:
          store.marketing?.ga4Id || store.marketing?.metaPixelId
            ? {
                ga4Id: store.marketing.ga4Id ?? null,
                metaPixelId: store.marketing.metaPixelId ?? null,
                serverPurchase: !!(store.marketing.ga4Id && store.marketing.ga4SecretSealed),
              }
            : null,
        appearance,
        categories,
      },
    };
  }

  /** Cartão de produto: preço da variação mais barata e, se houver uma só variação, o atalho para a sacola. */
  private card(p: ProductLite, vs: VariantLite[]) {
    if (!vs.length) return null;
    const cheapest = vs.reduce((a, b) => (b.priceCents < a.priceCents ? b : a));
    const single = vs.length === 1 && available(vs[0]!) > 0 ? String(vs[0]!._id) : null;
    return {
      id: String(p._id),
      slug: p.slug,
      name: p.name,
      image: p.images[0] ? this.uploads.url(p.images[0].key) : null,
      hoverImage: p.images[1] ? this.uploads.url(p.images[1].key) : null,
      priceCents: cheapest.priceCents,
      compareAtPriceCents: cheapest.compareAtPriceCents && cheapest.compareAtPriceCents > cheapest.priceCents ? cheapest.compareAtPriceCents : null,
      options: p.options.map((o) => ({ name: o.name ?? '', count: o.values?.length ?? 0 })),
      inStock: vs.some((v) => available(v) > 0),
      featured: !!p.featured,
      /** Assinatura: o cartão leva à página do produto (não vai para a sacola). */
      subscription: !!p.subscription,
      categoryIds: p.categoryIds.map(String),
      variantId: p.subscription ? null : single,
    };
  }

  private async cards(storeId: Types.ObjectId, products: ProductLite[]) {
    const variants = await this.variants
      .find({ storeId, productId: { $in: products.map((p) => p._id) }, active: { $ne: false } })
      .select('productId priceCents compareAtPriceCents stock reserved')
      .lean();
    const byProduct = new Map<string, VariantLite[]>();
    for (const v of variants) {
      const k = String(v.productId);
      byProduct.set(k, [...(byProduct.get(k) ?? []), v]);
    }
    return products.map((p) => this.card(p, byProduct.get(String(p._id)) ?? [])).filter((p) => p !== null);
  }

  /** Página inicial: destaques primeiro, depois os mais novos. */
  async home(slug: string) {
    const { storeId, shell } = await this.shell(slug);
    const products = await this.products
      .find({ storeId, status: 'active' })
      .sort({ featured: -1, createdAt: -1 })
      .limit(PAGE_SIZE)
      .select('name slug images options categoryIds featured subscription')
      .lean();
    return { ...shell, products: await this.cards(storeId, products) };
  }

  /** Catálogo: filtro por categoria (com as subcategorias), busca pelo nome, ordem e páginas. */
  async catalog(slug: string, q: CatalogQuery) {
    const { storeId, shell } = await this.shell(slug);
    const match: Record<string, unknown> = { storeId, status: 'active' };
    let category: { id: string; name: string; slug: string } | null = null;
    if (q.category) {
      const c = await this.categories.findOne({ storeId, slug: q.category }).lean();
      if (!c) throw notFound('Categoria não encontrada.');
      const children = await this.categories.find({ storeId, parentId: c._id }).select('_id').lean();
      match.categoryIds = { $in: [c._id, ...children.map((x) => x._id)] };
      category = { id: String(c._id), name: c.name, slug: c.slug };
    }
    if (q.q) match.name = new RegExp(escapeRegex(q.q), 'i');

    const sort: Record<string, 1 | -1> =
      q.sort === 'price-asc'
        ? { minPrice: 1, _id: 1 }
        : q.sort === 'price-desc'
          ? { minPrice: -1, _id: 1 }
          : q.sort === 'newest'
            ? { createdAt: -1, _id: 1 }
            : { featured: -1, createdAt: -1, _id: 1 };
    const pipeline: PipelineStage[] = [
      { $match: match },
      {
        $lookup: {
          from: 'variants',
          let: { pid: '$_id' },
          pipeline: [
            { $match: { $expr: { $and: [{ $eq: ['$productId', '$$pid'] }, { $eq: ['$storeId', storeId] }] }, active: { $ne: false } } },
            { $project: { priceCents: 1 } },
          ],
          as: 'v',
        },
      },
      { $match: { 'v.0': { $exists: true } } },
      { $addFields: { minPrice: { $min: '$v.priceCents' } } },
      { $sort: sort },
      {
        $facet: {
          items: [
            { $skip: (q.page - 1) * PAGE_SIZE },
            { $limit: PAGE_SIZE },
            { $project: { name: 1, slug: 1, images: 1, options: 1, categoryIds: 1, featured: 1, subscription: 1 } },
          ],
          total: [{ $count: 'n' }],
        },
      },
    ];
    const [res] = await this.products.aggregate<{ items: ProductLite[]; total: { n: number }[] }>(pipeline);
    const total = res?.total[0]?.n ?? 0;
    return {
      ...shell,
      category,
      query: q.q ?? '',
      sort: q.sort,
      page: q.page,
      pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
      total,
      products: await this.cards(storeId, res?.items ?? []),
    };
  }

  /** Página do produto: fotos, opções, variações com preço e disponibilidade, e produtos parecidos. */
  async product(slug: string, productSlug: string) {
    const { storeId, shell } = await this.shell(slug);
    const p = await this.products.findOne({ storeId, slug: productSlug, status: 'active' }).lean();
    if (!p) throw notFound('Produto não encontrado.');
    const vs = await this.variants.find({ storeId, productId: p._id, active: { $ne: false } }).sort({ position: 1, _id: 1 }).lean();
    if (!vs.length) throw notFound('Produto não encontrado.');

    const related = await this.products
      .find({ storeId, status: 'active', _id: { $ne: p._id }, ...(p.categoryIds.length ? { categoryIds: { $in: p.categoryIds } } : {}) })
      .sort({ featured: -1, createdAt: -1 })
      .limit(4)
      .select('name slug images options categoryIds featured subscription')
      .lean();
    const catIds = new Set(p.categoryIds.map(String));

    return {
      ...shell,
      product: {
        id: String(p._id),
        slug: p.slug,
        name: p.name,
        description: p.description ?? '',
        subscription: !!p.subscription,
        images: p.images.map((i) => ({ url: this.uploads.url(i.key), alt: i.alt || p.name })),
        options: p.options.map((o) => ({ name: o.name ?? '', values: o.values ?? [] })),
        variants: vs.map((v) => ({
          id: String(v._id),
          options: optionsOf(v),
          priceCents: v.priceCents,
          compareAtPriceCents: v.compareAtPriceCents && v.compareAtPriceCents > v.priceCents ? v.compareAtPriceCents : null,
          stock: Math.min(available(v), MAX_SHOWN_STOCK),
        })),
        categories: shell.categories.filter((c) => catIds.has(c.id)).map(({ id, name, slug }) => ({ id, name, slug })),
        seo: { title: p.seo?.title || '', description: p.seo?.description || '' },
      },
      related: await this.cards(storeId, related),
    };
  }

  /**
   * Preço da sacola: o navegador guarda só variação e quantidade; preço, nome e
   * estoque saem daqui. Quantidades acima do disponível são reduzidas e itens
   * que saíram da loja voltam marcados, para a sacola avisar o cliente.
   */
  async cart(slug: string, dto: CartDto) {
    const store = await this.store(slug);
    const storeId = store._id;
    const ids = [...new Set(dto.items.map((i) => i.variantId))];
    const vs = await this.variants.find({ storeId, _id: { $in: ids.map((id) => oid(id)) }, active: { $ne: false } }).lean();
    const ps = await this.products
      .find({ storeId, _id: { $in: vs.map((v) => v.productId) }, status: 'active' })
      .select('name slug images options subscription')
      .lean();
    // Assinatura não vai para a sacola: a linha volta como "saiu da loja".
    const productOf = new Map(ps.filter((p) => !p.subscription).map((p) => [String(p._id), p]));
    const variantOf = new Map(vs.map((v) => [String(v._id), v]));

    const seen = new Set<string>();
    const lines = dto.items
      .filter((i) => !seen.has(i.variantId) && !!seen.add(i.variantId))
      .map((i) => {
        const v = variantOf.get(i.variantId);
        const p = v && productOf.get(String(v.productId));
        if (!v || !p) return { variantId: i.variantId, status: 'removed' as const, requested: i.quantity };
        const stock = Math.min(available(v), MAX_SHOWN_STOCK);
        const quantity = Math.min(i.quantity, stock);
        const opts = optionsOf(v);
        return {
          variantId: i.variantId,
          status: stock === 0 ? ('unavailable' as const) : quantity < i.quantity ? ('reduced' as const) : ('ok' as const),
          requested: i.quantity,
          quantity,
          stock,
          productId: String(p._id),
          productSlug: p.slug,
          name: p.name,
          variantLabel: p.options.map((o) => opts[o.name ?? '']).filter(Boolean).join(' / '),
          image: p.images[0] ? this.uploads.url(p.images[0].key) : null,
          unitPriceCents: v.priceCents,
          compareAtPriceCents: v.compareAtPriceCents && v.compareAtPriceCents > v.priceCents ? v.compareAtPriceCents : null,
          totalCents: v.priceCents * quantity,
        };
      });
    let subtotalCents = 0;
    let count = 0;
    for (const l of lines) {
      if (l.status === 'removed') continue;
      subtotalCents += l.totalCents;
      count += l.quantity;
    }
    return { lines, subtotalCents, count };
  }
}

@Public()
@Controller('public/storefront/:slug')
export class StorefrontController {
  constructor(private readonly storefront: StorefrontService) {}

  @Get()
  home(@Param('slug', { schema: slugParam }) slug: string) {
    return this.storefront.home(slug);
  }

  /** Endereço antigo: o atual, para a loja redirecionar o cliente. */
  @Get('moved')
  moved(@Param('slug', { schema: slugParam }) slug: string) {
    return this.storefront.movedTo(slug);
  }

  @Get('shell')
  async shell(@Param('slug', { schema: slugParam }) slug: string) {
    return (await this.storefront.shell(slug)).shell;
  }

  @Get('products')
  catalog(@Param('slug', { schema: slugParam }) slug: string, @Query({ schema: catalogQuery }) q: CatalogQuery) {
    return this.storefront.catalog(slug, q);
  }

  @Get('products/:product')
  product(@Param('slug', { schema: slugParam }) slug: string, @Param('product', { schema: slugParam }) product: string) {
    return this.storefront.product(slug, product);
  }

  @Post('cart')
  @HttpCode(200)
  cart(@Param('slug', { schema: slugParam }) slug: string, @Body({ schema: cartSchema }) dto: CartDto) {
    return this.storefront.cart(slug, dto);
  }
}

/**
 * Pergunta do Caddy ("on-demand TLS"): pode emitir certificado para este endereço?
 * 200 sim, 404 não. Sem isso, qualquer subdomínio inventado gastaria certificados.
 */
@Public()
@Controller('public/tls-check')
export class TlsCheckController {
  constructor(private readonly storefront: StorefrontService) {}

  @Get()
  async check(@Query('domain', { schema: z.string().max(253) }) domain: string) {
    if (!(await this.storefront.knowsHost(domain))) throw notFound('Endereço desconhecido.');
    return { ok: true };
  }
}
