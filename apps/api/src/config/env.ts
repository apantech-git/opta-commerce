import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

/** Variáveis de ambiente da API, validadas na subida: falta ou valor errado impede o start. */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3333),
  MONGODB_URI: z.string().min(1),
  CORS_ORIGINS: z.string().default(''),

  /** Segredo HS256 dos tokens de acesso (mínimo 32 bytes: `openssl rand -base64 32`). */
  JWT_SECRET: z.string().min(32, 'JWT_SECRET precisa de pelo menos 32 caracteres'),
  JWT_ISSUER: z.string().default('opta-api'),

  /** Endereço público da API, usado para montar as URLs das imagens. */
  PUBLIC_URL: z.url().default('http://localhost:3333'),
  /** Pasta das imagens enviadas (na VPS, um volume do Docker). */
  UPLOADS_DIR: z.string().default('storage/uploads'),

  /** Cadastro aberto de lojistas (`POST /v1/auth/signup`). Fechado até o lançamento. */
  SIGNUP_ENABLED: bool.default(false),

  /** Asaas (pagamentos). Sem a chave, a loja não ativa pagamentos (o resto da API funciona). */
  ASAAS_API_URL: z.url().default('https://api-sandbox.asaas.com/v3'),
  ASAAS_API_KEY: z.string().default(''),
  /** Senha que o Asaas manda nos avisos (webhooks), cabeçalho `asaas-access-token`: 32 a 255 caracteres. */
  ASAAS_WEBHOOK_TOKEN: z
    .string()
    .default('')
    .refine((v) => v === '' || (v.length >= 32 && v.length <= 255 && !/\s/.test(v)), 'ASAAS_WEBHOOK_TOKEN precisa de 32 a 255 caracteres, sem espaços'),
  /** Carteira da conta Opta que recebe a comissão (split). Vazia: vendas sem split. */
  ASAAS_PLATFORM_WALLET_ID: z.string().default(''),
  /** Quem recebe os alertas do Asaas quando os avisos falham. */
  ASAAS_NOTIFY_EMAIL: z.string().default(''),
  /**
   * Chave que criptografa as chaves de API das subcontas no banco (`openssl rand -base64 48`).
   * Vazia: derivada do JWT_SECRET (trocar o JWT_SECRET então invalida as chaves guardadas).
   */
  PAYMENTS_SECRET: z.string().default(''),

  /** Melhor Envio (cotação de frete). Sem o token, a loja não calcula frete nem fecha pedidos. */
  MELHOR_ENVIO_API_URL: z.url().default('https://sandbox.melhorenvio.com.br/api/v2'),
  MELHOR_ENVIO_TOKEN: z.string().default(''),
  /** E-mail de contato técnico que o Melhor Envio pede no User-Agent. */
  MELHOR_ENVIO_CONTACT: z.string().default(''),

  /**
   * Login dos clientes nas lojas com Google e Facebook. Sem as chaves, o botão
   * não aparece (o cadastro por e-mail funciona sempre). Endereço de retorno a
   * cadastrar no provedor: `<PUBLIC_URL>/v1/public/customer-auth/<google|facebook>/callback`.
   */
  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  FACEBOOK_APP_ID: z.string().default(''),
  FACEBOOK_APP_SECRET: z.string().default(''),

  /**
   * Instagram das lojas (menu Redes sociais), pelo produto "Instagram API" do
   * app da Meta: o ID e o segredo são os do Instagram, não os do Facebook.
   * Endereço de retorno a cadastrar: `<PUBLIC_URL>/v1/public/instagram/callback`.
   * Sem as chaves, em desenvolvimento entra uma conta de demonstração.
   */
  INSTAGRAM_APP_ID: z.string().default(''),
  INSTAGRAM_APP_SECRET: z.string().default(''),

  /**
   * E-mail (SMTP) dos avisos de mensagens. Sem SMTP_HOST, nada é enviado: em
   * desenvolvimento o e-mail é salvo em storage/mails para conferir.
   * Porta 465 usa SSL direto (SMTP_SECURE=true); 587 usa STARTTLS.
   */
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: bool.default(false),
  SMTP_USER: z.string().default(''),
  SMTP_PASS: z.string().default(''),
  /** Remetente: "Nome <endereco@dominio>". O nome muda conforme quem fala (a loja ou a Opta). */
  MAIL_FROM: z.string().default('Opta Commerce <nao-responda@optacommerce.com.br>'),
  /** Quem na Opta recebe as mensagens das lojas (separados por vírgula). Vazio: os administradores da plataforma. */
  SUPPORT_EMAIL: z.string().default(''),
  /** Endereço do painel, para os links dos e-mails. Vazio: o PUBLIC_URL (em desenvolvimento, localhost:5173). */
  DASHBOARD_URL: z.string().default(''),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Configuração inválida da API:\n${lines.join('\n')}`);
  }
  return parsed.data;
}
