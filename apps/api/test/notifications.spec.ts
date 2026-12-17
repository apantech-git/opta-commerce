import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, createProduct, signup, startTestApp, type TestApp } from './helpers.js';

describe('avisos do painel', () => {
  let t: TestApp;
  let owner: Awaited<ReturnType<typeof signup>>;

  beforeAll(async () => {
    t = await startTestApp();
    owner = await signup(t, 'aviso');
  });
  afterAll(async () => {
    await t?.close();
  });

  const list = async () => (await t.http().get('/v1/notifications').set(bearer(owner.token)).expect(200)).body;
  const ids = (body: { items: { id: string }[] }) => body.items.map((i) => i.id.split(':')[0]);

  it('loja nova: mostra os passos da configuração', async () => {
    const body = await list();
    expect(ids(body)).toEqual(['setup-profile', 'setup-address', 'setup-payments', 'setup-products', 'setup-appearance']);
    expect(body.setup).toEqual({ done: 0, total: 5 });
    expect(body.items[0]).toMatchObject({ kind: 'setup', href: '/configuracoes?aba=loja', body: expect.stringContaining('CPF ou CNPJ') });
  });

  it('cada aviso some quando o passo é feito', async () => {
    await t
      .http()
      .patch('/v1/store')
      .set(bearer(owner.token))
      .send({
        legalName: 'Loja Teste Ltda',
        document: '11.222.333/0001-81',
        email: 'loja@exemplo.com',
        whatsapp: '(11) 98888-7777',
        address: { zip: '01310-100', street: 'Avenida Paulista', number: '1000', district: 'Bela Vista', city: 'São Paulo', state: 'SP' },
      })
      .expect(200);
    await createProduct(t, owner.token, { status: 'active' });
    const body = await list();
    // O produto de teste tem uma variação abaixo do estoque mínimo (2 de 3).
    expect(ids(body)).toEqual(['stock', 'setup-payments', 'setup-appearance']);
    expect(body.items[0]).toMatchObject({ kind: 'action', href: '/estoque?baixo=1', body: expect.stringContaining('1 no estoque mínimo') });
    expect(body.setup).toEqual({ done: 3, total: 5 });
  });

  it('pede login', async () => {
    await t.http().get('/v1/notifications').expect(401);
  });
});
