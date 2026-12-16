import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import request from 'supertest';

/**
 * Sobe a API inteira contra um banco de teste descartável no Mongo local
 * (`pnpm db:up`). Cada arquivo de teste usa um banco novo, apagado no fim.
 */
/**
 * `env` sobrescreve as variáveis padrão do teste (ex.: `{ SIGNUP_ENABLED: 'false' }`);
 * `overrides` troca serviços por versões de teste (ex.: o gateway de pagamento).
 */
export async function startTestApp(env: Record<string, string> = {}, overrides: { provide: unknown; useValue: unknown }[] = []) {
  const dbName = `opta_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uploads = mkdtempSync(join(tmpdir(), 'opta-uploads-'));
  process.env.MONGODB_URI = `mongodb://localhost:27017/${dbName}?replicaSet=rs0&directConnection=true`;
  process.env.JWT_SECRET = 'teste-teste-teste-teste-teste-teste-123456';
  process.env.UPLOADS_DIR = uploads;
  process.env.PUBLIC_URL = 'http://localhost:3333';
  process.env.SIGNUP_ENABLED = 'true';
  process.env.NODE_ENV = 'test';
  Object.assign(process.env, env);

  const { AppModule } = await import('../src/app.module.js');
  const { configureApp } = await import('../src/main.js');
  let builder = Test.createTestingModule({ imports: [AppModule] });
  for (const o of overrides) builder = builder.overrideProvider(o.provide).useValue(o.useValue);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    logger: process.env.TEST_LOG ? ['error'] : false,
  });
  configureApp(app);
  await app.init();

  const connection = app.get<Connection>(getConnectionToken());
  // Os índices únicos precisam existir antes dos testes de duplicidade.
  await Promise.all(Object.values(connection.models).map((m) => m.syncIndexes()));

  return {
    app,
    http: () => request(app.getHttpServer()),
    async close() {
      await connection.dropDatabase();
      await app.close();
      rmSync(uploads, { recursive: true, force: true });
    },
  };
}

export type TestApp = Awaited<ReturnType<typeof startTestApp>>;

let seq = 0;

/** Cria um lojista com a própria loja e devolve o token e o cookie de renovação. */
export async function signup(t: TestApp, prefix = 'loja') {
  seq += 1;
  const tag = `${prefix}${seq}${Math.random().toString(36).slice(2, 6)}`;
  const res = await t
    .http()
    .post('/v1/auth/signup')
    .send({
      name: `Dona ${tag}`,
      email: `${tag}@exemplo.com`,
      password: 'senha-forte-123',
      store: { name: `Loja ${tag}`, slug: tag },
    })
    .expect(201);
  return {
    token: res.body.accessToken as string,
    cookie: refreshCookieOf(res.headers['set-cookie']),
    storeId: res.body.store.id as string,
    userId: res.body.user.id as string,
    email: `${tag}@exemplo.com`,
  };
}

export function refreshCookieOf(setCookie: string | string[] | undefined) {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  return list.find((c) => c.startsWith('opta_rt='))?.split(';')[0] ?? '';
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

export async function createProduct(t: TestApp, token: string, overrides: Record<string, unknown> = {}) {
  const res = await t
    .http()
    .post('/v1/products')
    .set(bearer(token))
    .send({
      name: 'Óculos de sol Aviador Clássico',
      status: 'active',
      options: [{ name: 'Armação', values: ['Dourado', 'Prata'] }],
      variants: [
        { options: { Armação: 'Dourado' }, priceCents: 24990, stock: 10, minStock: 3, sku: `AV-DOU-${seq}${Date.now()}` },
        { options: { Armação: 'Prata' }, priceCents: 27990, stock: 2, minStock: 3 },
      ],
      ...overrides,
    })
    .expect(201);
  return res.body as { id: string; variants: { id: string; stock: number }[] };
}

export type { INestApplication };
