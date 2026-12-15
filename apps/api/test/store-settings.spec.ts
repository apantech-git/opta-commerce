import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, signup, startTestApp, type TestApp } from './helpers.js';

describe('dados da loja', () => {
  let t: TestApp;
  let token: string;

  const save = (body: object, status = 200) => t.http().patch('/v1/store').set(bearer(token)).send(body).expect(status);

  beforeAll(async () => {
    t = await startTestApp();
    token = (await signup(t, 'dados')).token;
  });
  afterAll(async () => {
    await t?.close();
  });

  it('salva contato, documento e endereço', async () => {
    const res = await save({
      name: 'Loja Nova',
      legalName: 'Loja Nova Ltda',
      document: '11.222.333/0001-81',
      email: 'Contato@LojaNova.com.br',
      phone: '(11) 3333-4444',
      whatsapp: '(11) 98888-7777',
      address: {
        zip: '01310-100',
        street: 'Avenida Paulista',
        number: '1000',
        district: 'Bela Vista',
        city: 'São Paulo',
        state: 'sp',
      },
    });
    expect(res.body).toMatchObject({
      name: 'Loja Nova',
      documentType: 'cnpj',
      document: '11222333000181',
      email: 'contato@lojanova.com.br',
      phone: '1133334444',
      whatsapp: '11988887777',
      address: { zip: '01310100', state: 'SP' },
    });
  });

  it('apaga campos opcionais enviados vazios e mantém os não enviados', async () => {
    const res = await save({ whatsapp: '', legalName: null, document: '', address: null });
    expect(res.body).toMatchObject({
      name: 'Loja Nova',
      whatsapp: null,
      legalName: null,
      document: null,
      documentType: null,
      address: null,
      email: 'contato@lojanova.com.br',
      phone: '1133334444',
    });
    // A loja pública deixa de mostrar o WhatsApp.
    const slug = res.body.slug;
    const shell = await t.http().get(`/v1/public/storefront/${slug}/shell`).expect(200);
    expect(JSON.stringify(shell.body)).not.toContain('11988887777');
  });

  it('recusa nome vazio, documento e telefone inválidos', async () => {
    await save({ name: '' }, 422);
    await save({ document: '111.111.111-11' }, 422);
    await save({ whatsapp: '123' }, 422);
  });
});
