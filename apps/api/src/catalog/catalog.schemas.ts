import { type InferSchemaType, Schema, type Types } from 'mongoose';
import { tenantPlugin } from '../common/tenant.plugin.js';

// ---------- Categoria ----------
export const CategorySchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true },
    parentId: { type: Schema.Types.ObjectId, default: null },
    position: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'categories' },
);
CategorySchema.index({ storeId: 1, slug: 1 }, { unique: true });
CategorySchema.plugin(tenantPlugin);
export type Category = InferSchemaType<typeof CategorySchema> & { _id: Types.ObjectId };
export const CATEGORY_MODEL = 'Category';

// ---------- Produto ----------
const ProductImageSchema = new Schema(
  {
    imageId: { type: Schema.Types.ObjectId, required: true },
    key: { type: String, required: true },
    alt: { type: String, default: '' },
  },
  { _id: false },
);

const OptionSchema = new Schema({ name: String, values: [String] }, { _id: false });

export const PRODUCT_STATUS = ['draft', 'active', 'archived'] as const;

export const ProductSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true },
    description: { type: String, default: '' },
    status: { type: String, enum: PRODUCT_STATUS, default: 'draft' },
    categoryIds: { type: [Schema.Types.ObjectId], default: [] },
    /** A primeira é a capa. Guarda a chave do arquivo; a URL é montada na resposta. */
    images: { type: [ProductImageSchema], default: [] },
    /** Ex.: [{ name: 'Cor', values: ['Bege', 'Preto'] }]. Vazio = produto sem variações. */
    options: { type: [OptionSchema], default: [] },
    featured: { type: Boolean, default: false },
    /** Vendido por assinatura mensal: cobrança automática no cartão e um envio por mês (não entra na sacola). */
    subscription: { type: Boolean, default: false },
    seo: { title: String, description: String },
  },
  { timestamps: true, collection: 'products' },
);
ProductSchema.index({ storeId: 1, slug: 1 }, { unique: true });
ProductSchema.index({ storeId: 1, status: 1, createdAt: -1 });
ProductSchema.plugin(tenantPlugin);
export type Product = InferSchemaType<typeof ProductSchema> & { _id: Types.ObjectId };
export const PRODUCT_MODEL = 'Product';

// ---------- Variação (onde ficam preço e estoque) ----------
export const VariantSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, required: true, index: true },
    productId: { type: Schema.Types.ObjectId, required: true, index: true },
    sku: { type: String, default: undefined },
    /** Ex.: { Cor: 'Bege' }. `{}` na variação única de um produto sem opções. */
    options: { type: Map, of: String, default: {} },
    priceCents: { type: Number, required: true, min: 0 },
    compareAtPriceCents: { type: Number, default: null },
    weightGrams: { type: Number, default: null },
    dimensions: { lengthCm: Number, widthCm: Number, heightCm: Number },
    /** Saldo físico. Só muda pelo módulo de estoque (com histórico). */
    stock: { type: Number, required: true, min: 0, default: 0 },
    /** Reservado por pedidos aguardando pagamento (semana 3). */
    reserved: { type: Number, required: true, min: 0, default: 0 },
    minStock: { type: Number, min: 0, default: 0 },
    active: { type: Boolean, default: true },
    position: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'variants' },
);
VariantSchema.index(
  { storeId: 1, sku: 1 },
  { unique: true, partialFilterExpression: { sku: { $type: 'string' } } },
);
VariantSchema.plugin(tenantPlugin);
export type Variant = InferSchemaType<typeof VariantSchema> & { _id: Types.ObjectId };
export const VARIANT_MODEL = 'Variant';

// ---------- Movimentação de estoque (histórico e auditoria) ----------
export const MOVEMENT_TYPES = ['initial', 'in', 'out', 'set', 'sale', 'reserve', 'release', 'cancel'] as const;
export const MOVEMENT_REASONS = ['compra', 'perda', 'devolucao', 'inventario', 'outro'] as const;

export const StockMovementSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, required: true, index: true },
    variantId: { type: Schema.Types.ObjectId, required: true },
    productId: { type: Schema.Types.ObjectId, required: true },
    type: { type: String, enum: MOVEMENT_TYPES, required: true },
    /** Quanto o saldo mudou (negativo na saída). */
    delta: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    reason: { type: String, enum: MOVEMENT_REASONS, default: null },
    note: { type: String, default: '' },
    userId: { type: Schema.Types.ObjectId, default: null },
    orderId: { type: Schema.Types.ObjectId, default: null },
    at: { type: Date, default: Date.now },
  },
  { collection: 'stock_movements' },
);
StockMovementSchema.index({ storeId: 1, variantId: 1, at: -1 });
StockMovementSchema.plugin(tenantPlugin);
export type StockMovement = InferSchemaType<typeof StockMovementSchema> & { _id: Types.ObjectId };
export const STOCK_MOVEMENT_MODEL = 'StockMovement';

// ---------- Imagem enviada ----------
export const ImageSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, required: true, index: true },
    key: { type: String, required: true, unique: true },
    width: Number,
    height: Number,
    size: Number,
    uploadedBy: { type: Schema.Types.ObjectId, default: null },
  },
  { timestamps: true, collection: 'images' },
);
ImageSchema.plugin(tenantPlugin);
export type Image = InferSchemaType<typeof ImageSchema> & { _id: Types.ObjectId };
export const IMAGE_MODEL = 'Image';
