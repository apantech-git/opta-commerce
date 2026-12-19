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

/**
 * Aparência da loja virtual: modelo, logo, banner, cores e textos. A chave da
 * imagem fica junto do id para a loja montar o endereço sem outra consulta.
 */
const AppearanceSchema = new Schema(
  {
    template: { type: String, required: true },
    logoImageId: { type: Schema.Types.ObjectId, default: null },
    logoKey: { type: String, default: null },
    bannerImageId: { type: Schema.Types.ObjectId, default: null },
    bannerKey: { type: String, default: null },
    colors: { primary: String, accent: String, background: String, text: String },
    texts: {
      announcement: String,
      heroEyebrow: String,
      heroTitle: String,
      heroSubtitle: String,
      heroCta: String,
      featuredTitle: String,
      about: String,
    },
    /** Tela de abertura (logo + frase). Lojas salvas antes dela usam o padrão. */
    intro: { enabled: Boolean, animation: String, text: String, background: String, seconds: Number },
    updatedAt: Date,
  },
  { _id: false },
);

/**
 * Conta de recebimento da loja no gateway (subconta do Asaas). A chave de API
 * fica criptografada e nunca sai da API.
 */
const PaymentsSchema = new Schema(
  {
    provider: { type: String, enum: ['asaas'], required: true },
    /** `creating`: pedido de abertura em andamento (evita abrir duas contas). */
    state: { type: String, enum: ['creating', 'active'], required: true },
    accountId: String,
    walletId: String,
    apiKeySealed: String,
    status: { commercialInfo: String, bankAccountInfo: String, documentation: String, general: String },
    /** Dados informados na abertura, além dos da loja. */
    incomeCents: Number,
    companyType: String,
    birthDate: String,
    activatedAt: Date,
    checkedAt: Date,
    /** A conta já tem chave Pix (criada pela Opta na aprovação ou no primeiro Pix). */
    pixKey: Boolean,
  },
  { _id: false },
);

/** A loja (tenant). Não leva storeId: ela é a raiz. */
export const StoreSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    /** Subdomínio: `<slug>.serv.optacommerce.com.br`. */
    slug: { type: String, required: true, lowercase: true, unique: true },
    /** Endereços antigos (o mais recente primeiro): quem acessa é levado ao atual, e outra loja não pode usá-los. */
    previousSlugs: { type: [String], default: undefined, index: true },
    /** Última troca de endereço (para o intervalo entre trocas). */
    slugChangedAt: Date,
    legalName: String,
    documentType: { type: String, enum: ['cpf', 'cnpj'] },
    document: String,
    email: String,
    phone: String,
    whatsapp: String,
    address: { type: AddressSchema, default: undefined },
    status: { type: String, enum: ['draft', 'active', 'suspended'], default: 'draft' },
    /** Última suspensão pela Opta (fica guardada depois da reativação, como histórico). */
    suspension: {
      type: new Schema({ at: Date, reason: String, by: String, reactivatedAt: Date }, { _id: false }),
      default: undefined,
    },
    /** Último número de pedido usado (o primeiro pedido é o #1001). */
    orderSeq: { type: Number, default: 1000 },
    /** Sem valor até o lojista salvar a aparência pela primeira vez (a loja usa o padrão). */
    appearance: { type: AppearanceSchema, default: undefined },
    payments: { type: PaymentsSchema, default: undefined },
    /** Google Analytics 4 e Pixel da Meta na loja virtual (a chave do Measurement Protocol fica criptografada). */
    marketing: {
      type: new Schema({ ga4Id: String, ga4SecretSealed: String, metaPixelId: String }, { _id: false }),
      default: undefined,
    },
  },
  { timestamps: true, collection: 'stores' },
);

export type Store = InferSchemaType<typeof StoreSchema> & { _id: Types.ObjectId };
StoreSchema.index({ 'payments.accountId': 1 }, { sparse: true });

export const STORE_MODEL = 'Store';

/** Slugs que não podem virar loja (subdomínios da plataforma). */
export const RESERVED_SLUGS = new Set([
  'www', 'api', 'app', 'serv', 'admin', 'dashboard', 'painel', 'mail', 'email', 'smtp',
  'static', 'cdn', 'assets', 'uploads', 'status', 'help', 'ajuda', 'suporte', 'blog',
  'loja', 'lojas', 'opta', 'optacommerce', 'apantech', 'teste', 'test', 'dev', 'staging',
]);
