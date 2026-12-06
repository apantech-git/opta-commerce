import { authenticationStoreContract } from '@nestjs/authentication/testing';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { MongoRefreshTokenStore } from './refresh-token.store.js';

/** O contrato oficial do @nestjs/authentication, contra o Mongo local (`pnpm db:up`). */
describe('MongoRefreshTokenStore', () => {
  let conn: mongoose.Connection;

  beforeAll(async () => {
    conn = await mongoose
      .createConnection(`mongodb://localhost:27017/opta_test_rt_${Date.now()}?replicaSet=rs0&directConnection=true`)
      .asPromise();
  });
  afterAll(async () => {
    await conn?.dropDatabase();
    await conn?.close();
  });

  const cases = authenticationStoreContract(() => ({ refreshTokens: new MongoRefreshTokenStore(conn) }), {
    contracts: ['refreshTokens'],
    concurrent: true,
  });
  for (const c of cases) {
    it(c.name, () => c.run());
  }
});
