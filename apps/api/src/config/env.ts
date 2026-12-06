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
