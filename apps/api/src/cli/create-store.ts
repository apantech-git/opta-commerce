/**
 * Cria uma loja com a dona, sem depender do cadastro público (SIGNUP_ENABLED).
 *
 * Os dados vêm de variáveis de ambiente, para a senha não ficar no histórico do shell:
 *   NAME, EMAIL, STORE_NAME, STORE_SLUG e, opcional, PASSWORD.
 * Sem PASSWORD, gera uma senha forte e mostra uma única vez.
 *
 * Na VPS:
 *   docker exec -e NAME=... -e EMAIL=... -e STORE_NAME=... -e STORE_SLUG=... \
 *     opta-api-1 node dist/cli/create-store.js
 */
import { randomBytes } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { AuthService } from '../auth/auth.service.js';
import { signupSchema } from '../auth/auth.dto.js';
// Liga as mensagens de validação em português.
import '../common/validation.js';

const generated = !process.env.PASSWORD;
const parsed = signupSchema.safeParse({
  name: process.env.NAME,
  email: process.env.EMAIL,
  password: process.env.PASSWORD || randomBytes(15).toString('base64url'),
  store: { name: process.env.STORE_NAME, slug: process.env.STORE_SLUG },
});

if (!parsed.success) {
  for (const issue of parsed.error.issues) console.error(`${issue.path.join('.')}: ${issue.message}`);
  process.exit(1);
}

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
try {
  const { userId, storeId } = await app.get(AuthService).createAccount(parsed.data);
  console.log(`Loja criada: ${parsed.data.store.name} (${parsed.data.store.slug}) id=${storeId}`);
  console.log(`Dona: ${parsed.data.name} <${parsed.data.email}> id=${userId}`);
  if (generated) console.log(`Senha provisória (anote agora, não aparece de novo): ${parsed.data.password}`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await app.close();
}
