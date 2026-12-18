/**
 * Dá (ou tira) o acesso à administração da plataforma: a visão da Opta com
 * todas as lojas. É o único jeito de criar um admin; a API não expõe isso.
 *
 * Os dados vêm de variáveis de ambiente, para a senha não ficar no histórico do shell:
 *   EMAIL e, para uma pessoa nova, NAME. PASSWORD é opcional: sem ela, uma
 *   pessoa nova recebe uma senha forte, mostrada uma única vez, e quem já
 *   existe mantém a senha que tem.
 *   REVOKE=1 tira o acesso.
 *
 * Quem é admin entra sempre na administração (não na loja, se também tiver uma).
 *
 * Local:  EMAIL=... NAME=... PASSWORD=... node --env-file .env dist/cli/create-admin.js
 * Na VPS: docker exec -e EMAIL=... -e NAME=... opta-api-1 node dist/cli/create-admin.js
 */
import { randomBytes } from 'node:crypto';
import { PasswordHasher } from '@nestjs/authentication';
import { NestFactory } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { z } from 'zod';
import { AppModule } from '../app.module.js';
import { USER_MODEL, type User } from '../users/user.schema.js';
import '../common/validation.js';

const parsed = z
  .object({
    email: z.email().trim().toLowerCase(),
    name: z.string().trim().min(2).max(80).optional(),
    password: z.string().min(10, 'A senha precisa de pelo menos 10 caracteres.').max(200).optional(),
    revoke: z.boolean(),
  })
  .safeParse({
    email: process.env.EMAIL,
    name: process.env.NAME || undefined,
    password: process.env.PASSWORD || undefined,
    revoke: process.env.REVOKE === '1',
  });

if (!parsed.success) {
  for (const issue of parsed.error.issues) console.error(`${issue.path.join('.')}: ${issue.message}`);
  process.exit(1);
}
const { email, name, password, revoke } = parsed.data;

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
try {
  const users = app.get<Model<User>>(getModelToken(USER_MODEL));
  const hasher = app.get(PasswordHasher);
  const found = await users.findOne({ email }).lean();

  if (revoke) {
    if (!found) throw new Error(`Não existe conta com ${email}.`);
    await users.updateOne({ _id: found._id }, { $unset: { platformRole: 1 } });
    console.log(`Acesso de admin retirado de ${email}.`);
  } else if (found) {
    const set: Record<string, unknown> = { platformRole: 'admin' };
    if (password) set.passwordHash = await hasher.hash(password);
    if (name) set.name = name;
    await users.updateOne({ _id: found._id }, { $set: set });
    console.log(`${found.name} <${email}> agora é admin da plataforma${password ? ' (senha trocada)' : ''}.`);
  } else {
    if (!name) throw new Error('Pessoa nova: informe NAME.');
    const secret = password ?? randomBytes(15).toString('base64url');
    await users.create({ email, name, passwordHash: await hasher.hash(secret), platformRole: 'admin' });
    console.log(`Admin criado: ${name} <${email}>`);
    if (!password) console.log(`Senha provisória (anote agora, não aparece de novo): ${secret}`);
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await app.close();
}
