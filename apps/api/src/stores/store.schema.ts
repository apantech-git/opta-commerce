import { type InferSchemaType, Schema, type Types } from 'mongoose';

const AddressSchema = new Schema(
  {
    zip: String,
    street: String,
    number: String,
    complement: String,
    district: String,
    city: String,
    state: String,
  },
  { _id: false },
);

/** A loja (tenant). Não leva storeId: ela é a raiz. */
export const StoreSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    /** Subdomínio: `<slug>.serv.optacommerce.com.br`. */
    slug: { type: String, required: true, lowercase: true, unique: true },
    legalName: String,
    documentType: { type: String, enum: ['cpf', 'cnpj'] },
    document: String,
    email: String,
    phone: String,
    whatsapp: String,
    address: { type: AddressSchema, default: undefined },
    status: { type: String, enum: ['draft', 'active', 'suspended'], default: 'draft' },
    /** Último número de pedido usado (o primeiro pedido é o #1001). */
    orderSeq: { type: Number, default: 1000 },
  },
  { timestamps: true, collection: 'stores' },
);

export type Store = InferSchemaType<typeof StoreSchema> & { _id: Types.ObjectId };
export const STORE_MODEL = 'Store';

/** Slugs que não podem virar loja (subdomínios da plataforma). */
export const RESERVED_SLUGS = new Set([
  'www', 'api', 'app', 'serv', 'admin', 'dashboard', 'painel', 'mail', 'email', 'smtp',
  'static', 'cdn', 'assets', 'uploads', 'status', 'help', 'ajuda', 'suporte', 'blog',
  'loja', 'lojas', 'opta', 'optacommerce', 'apantech', 'teste', 'test', 'dev', 'staging',
]);
