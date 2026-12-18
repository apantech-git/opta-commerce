import { inflateRawSync } from 'node:zlib';
import { PasswordHasher } from '@nestjs/authentication';
import { getModelToken } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildXlsx, sheet } from '../src/common/xlsx.js';
import { type CreateOrderInput, OrdersService } from '../src/orders/orders.service.js';
import { USER_MODEL, type User } from '../src/users/user.schema.js';
import { bearer, createProduct, signup, startTestApp, type TestApp } from './helpers.js';

/** Lê um .xlsx (ZIP) pelos cabeçalhos locais: nome do arquivo -> texto. */
function unzip(buf: Buffer) {
  const files = new Map<string, string>();
  let at = 0;
  while (buf.readUInt32LE(at) === 0x04034b50) {
    const size = buf.readUInt32LE(at + 18);
    const nameLen = buf.readUInt16LE(at + 26);
    const extra = buf.readUInt16LE(at + 28);
    const name = buf.toString('utf8', at + 30, at + 30 + nameLen);
    const start = at + 30 + nameLen + extra;
    files.set(name, inflateRawSync(buf.subarray(start, start + size)).toString('utf8'));
    at = start + size;
  }
  return files;
}

const sheetNames = (files: Map<string, string>) =>
  [...(files.get('xl/workbook.xml') ?? '').matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]);

/** Texto de uma aba pelo nome (na ordem do workbook). */
const sheetText = (files: Map<string, string>, name: string) =>
  files.get(`xl/worksheets/sheet${sheetNames(files).indexOf(name) + 1}.xml`) ?? '';

const address = { zip: '01310100', street: 'Avenida Paulista', number: '1000', district: 'Bela Vista', city: 'São Paulo', state: 'SP' };
const input = (variantId: string, email: string): CreateOrderInput => ({
  customer: { name: 'Cliente & Filha <teste>', email },
  address,
  items: [{ variantId, quantity: 1 }],
  shippingCents: 1500,
  payment: { method: 'pix' },
});

describe('planilha .xlsx', () => {
  it('gera um ZIP com as abas, tipos e texto escapado', () => {
    const file = buildXlsx([
      sheet<{ n: string; v: number; d: Date }>({
        name: 'Teste: [abc]',
        rows: [{ n: 'A & B <c>', v: 12345, d: new Date('2026-03-02T15:00:00-03:00') }],
        columns: [
          { header: 'Nome', value: (r) => r.n },
          { header: 'Valor', type: 'money', value: (r) => r.v },
          { header: 'Data', type: 'datetime', value: (r) => r.d },
        ],
      }),
    ]);
    const files = unzip(file);
    expect(sheetNames(files)).toEqual(['Teste   abc ']);
    const s = files.get('xl/worksheets/sheet1.xml')!;
    expect(s).toContain('A &amp; B &lt;c&gt;');
    expect(s).toContain('<c r="B2" s="2"><v>123.45</v></c>');
    // 02/03/2026 15:00 em Brasília = 46083 + 15/24.
    expect(s).toContain('<c r="C2" s="3"><v>46083.625</v></c>');
    expect(s).toContain('state="frozen"');
    expect(s).toContain('<autoFilter ref="A1:C2"/>');
  });
});

describe('relatórios da administração', () => {
  let t: TestApp;
  let admin = '';
  let ana: Awaited<ReturnType<typeof signup>>;
  let bia: Awaited<ReturnType<typeof signup>>;
  const q = 'from=2026-03-01&to=2026-03-31';

  const download = (kind: string, query = q, token = admin) =>
    t
      .http()
      .get(`/v1/admin/reports/${kind}?${query}`)
      .set(bearer(token))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });

  beforeAll(async () => {
    t = await startTestApp();
    const orders = t.app.get(OrdersService);
    ana = await signup(t, 'rela');
    bia = await signup(t, 'relb');
    for (const [owner, email] of [
      [ana, 'compradora.ana@exemplo.com'],
      [bia, 'compradora.bia@exemplo.com'],
    ] as const) {
      const p = await createProduct(t, owner.token, {
        options: [{ name: 'Cor', values: ['Preto'] }],
        variants: [{ options: { Cor: 'Preto' }, priceCents: 10000, stock: 50, sku: `SKU-${owner.storeId}` }],
      });
      const o = await orders.create(owner.storeId, input(p.variants[0]!.id, email), { at: new Date('2026-03-02T15:00:00-03:00') });
      await orders.markPaid(owner.storeId, o.id, { at: new Date('2026-03-02T15:05:00-03:00') });
    }

    const users: Model<User> = t.app.get(getModelToken(USER_MODEL));
    await users.create({
      email: 'relatorios@opta.test',
      name: 'Opta Relatórios',
      passwordHash: await t.app.get(PasswordHasher).hash('senha-master-123'),
      platformRole: 'admin',
    });
    admin = (await t.http().post('/v1/auth/login').send({ email: 'relatorios@opta.test', password: 'senha-master-123' }).expect(200)).body
      .accessToken;
  });
  afterAll(async () => {
    await t?.close();
  });

  it('só a equipe da Opta baixa', async () => {
    await download('pedidos', q, ana.token).expect(403);
    await t.http().get(`/v1/admin/reports/pedidos?${q}`).expect(401);
  });

  it('valida o período e o tipo', async () => {
    await download('pedidos', 'from=2026-03-31&to=2026-03-01').expect(422);
    await download('pedidos', 'from=ontem&to=2026-03-01').expect(422);
    await download('senhas').expect(422);
    await download('pedidos', `${q}&store=64b000000000000000000000`).expect(404);
  });

  it('conta as linhas antes de baixar', async () => {
    const c = (await t.http().get(`/v1/admin/reports/counts?${q}`).set(bearer(admin)).expect(200)).body;
    expect(c).toMatchObject({ stores: 2, orders: 2, items: 2, deliveries: 2, months: 2 });
    const one = (await t.http().get(`/v1/admin/reports/counts?${q}&store=${ana.storeId}`).set(bearer(admin)).expect(200)).body;
    expect(one).toMatchObject({ stores: 1, orders: 1 });
  });

  it('completo: uma aba por assunto, valores em reais e sem senha de cliente', async () => {
    const res = await download('completo').expect(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['content-disposition']).toContain('opta-completo-todas-as-lojas-2026-03-01-a-2026-03-31.xlsx');
    expect(res.headers['cache-control']).toBe('no-store');
    const files = unzip(res.body as Buffer);
    expect(sheetNames(files)).toEqual(['Resumo', 'Lojas', 'Pedidos', 'Itens vendidos', 'Clientes', 'Financeiro', 'Entregas']);

    const pedidos = sheetText(files, 'Pedidos');
    expect(pedidos).toContain('compradora.ana@exemplo.com');
    expect(pedidos).toContain('compradora.bia@exemplo.com');
    expect(pedidos).toContain('Cliente &amp; Filha &lt;teste&gt;');
    // Total de R$ 115,00 (produto + frete) e comissão de 2% (R$ 2,30).
    expect(pedidos).toContain('<v>115</v>');
    expect(pedidos).toContain('<v>2.3</v>');

    const clientes = sheetText(files, 'Clientes');
    expect(clientes).toContain('compradora.ana@exemplo.com');
    expect(clientes).not.toContain('passwordHash');
    expect(sheetText(files, 'Entregas')).toContain('Aguardando envio');
    expect(sheetText(files, 'Financeiro')).toContain('03/2026');
  });

  it('filtra por loja', async () => {
    const res = await download('pedidos', `${q}&store=${bia.storeId}`).expect(200);
    const files = unzip(res.body as Buffer);
    expect(sheetNames(files)).toEqual(['Pedidos']);
    const text = sheetText(files, 'Pedidos');
    expect(text).toContain('compradora.bia@exemplo.com');
    expect(text).not.toContain('compradora.ana@exemplo.com');
  });

  it('fora do período, a aba vem só com o cabeçalho', async () => {
    const res = await download('pedidos', 'from=2025-01-01&to=2025-01-31').expect(200);
    const text = sheetText(unzip(res.body as Buffer), 'Pedidos');
    expect(text).toContain('<autoFilter ref="A1:W1"/>');
    expect(text).not.toContain('compradora');
  });
});
