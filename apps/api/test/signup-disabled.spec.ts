import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from './helpers.js';

/** Arquivo próprio: a configuração do Nest é lida uma vez por processo de teste. */
describe('cadastro fechado (SIGNUP_ENABLED=false)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startTestApp({ SIGNUP_ENABLED: 'false' });
  });
  afterAll(async () => {
    await t?.close();
  });

  it('responde 404 antes de validar, com corpo vazio ou completo', async () => {
    const empty = await t.http().post('/v1/auth/signup').send({}).expect(404);
    expect(empty.body.fields).toBeUndefined();
    await t
      .http()
      .post('/v1/auth/signup')
      .send({
        name: 'Fulana',
        email: 'fulana@exemplo.com',
        password: 'senha-forte-123',
        store: { name: 'Loja', slug: 'loja-teste' },
      })
      .expect(404);
  });
});
