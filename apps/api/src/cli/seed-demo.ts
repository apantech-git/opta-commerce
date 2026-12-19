/**
 * Dados de exemplo para ver o painel funcionando: completa o catálogo com
 * óculos e cria clientes e pedidos dos últimos 30 dias, em todos os status.
 *
 * Usa os mesmos serviços da API (reserva, baixa e devolução de estoque,
 * números do cliente, histórico), então os dados ficam coerentes entre si.
 * Os clientes são fictícios, com e-mails @exemplo.com.
 *
 *   STORE_SLUG=illuminare pnpm --filter @opta/api seed:demo   (usa o dist: com pnpm dev ligado ou depois do build)
 *   Na VPS: docker exec -e STORE_SLUG=... opta-api-1 node dist/cli/seed-demo.js
 *
 * Recusa loja que já tem pedidos e, em produção, só roda com DEMO_EM_PRODUCAO=sim.
 */
import { NestFactory } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { AppModule } from '../app.module.js';
import { PRODUCT_MODEL, type Product } from '../catalog/catalog.schemas.js';
import type { CreateProductDto } from '../catalog/products.dto.js';
import { ProductsService } from '../catalog/products.service.js';
import { CouponsService } from '../coupons/coupons.js';
import { ORDER_MODEL, type Order } from '../orders/orders.schemas.js';
import { type CreateOrderInput, OrdersService } from '../orders/orders.service.js';
import { MEMBERSHIP_MODEL, type Membership } from '../stores/membership.schema.js';
import { STORE_MODEL, type Store } from '../stores/store.schema.js';
import '../common/validation.js';

const slug = process.env.STORE_SLUG;
if (!slug) {
  console.error('Informe a loja: STORE_SLUG=illuminare');
  process.exit(1);
}
if (process.env.NODE_ENV === 'production' && process.env.DEMO_EM_PRODUCAO !== 'sim') {
  console.error('Em produção os dados de exemplo misturam com vendas reais. Para rodar mesmo assim: DEMO_EM_PRODUCAO=sim');
  process.exit(1);
}

/** Sorteio com semente fixa: rodar de novo numa loja limpa gera os mesmos dados. */
let seed = 20261206;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) % 2 ** 32;
  return seed / 2 ** 32;
};
const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)]!;
const between = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));

const catalog: Omit<CreateProductDto, 'categoryIds' | 'images' | 'featured' | 'subscription' | 'seo' | 'slug'>[] = [
  {
    name: 'Óculos de sol Gatinho Retrô',
    description: 'Armação gatinho em acetato, lentes com proteção UV400.',
    status: 'active',
    options: [{ name: 'Armação', values: ['Preto', 'Tartaruga'] }],
    variants: [
      { options: { Armação: 'Preto' }, priceCents: 32990, stock: 14, minStock: 4 },
      { options: { Armação: 'Tartaruga' }, priceCents: 32990, stock: 9, minStock: 4 },
    ],
  },
  {
    name: 'Armação Redonda Vintage',
    description: 'Armação de grau redonda, metal leve com plaquetas de silicone.',
    status: 'active',
    options: [{ name: 'Cor', values: ['Dourado', 'Prata'] }],
    variants: [
      { options: { Cor: 'Dourado' }, priceCents: 29900, stock: 12, minStock: 3 },
      { options: { Cor: 'Prata' }, priceCents: 29900, stock: 8, minStock: 3 },
    ],
  },
  {
    name: 'Óculos de sol Quadrado Oversized',
    description: 'Quadrado grande, lentes degradê e hastes largas.',
    status: 'active',
    options: [{ name: 'Lente', values: ['Preta', 'Marrom'] }],
    variants: [
      { options: { Lente: 'Preta' }, priceCents: 27990, stock: 16, minStock: 4 },
      { options: { Lente: 'Marrom' }, priceCents: 27990, stock: 10, minStock: 4 },
    ],
  },
  {
    name: 'Óculos Clubmaster',
    description: 'Clássico meio aro, ponte em metal.',
    status: 'active',
    options: [{ name: 'Armação', values: ['Preto e dourado', 'Tartaruga e prata'] }],
    variants: [
      { options: { Armação: 'Preto e dourado' }, priceCents: 31990, stock: 11, minStock: 3 },
      { options: { Armação: 'Tartaruga e prata' }, priceCents: 31990, stock: 7, minStock: 3 },
    ],
  },
  {
    name: 'Estojo rígido com flanela',
    description: 'Estojo rígido com fecho magnético e flanela de microfibra.',
    status: 'active',
    options: [],
    variants: [{ options: {}, priceCents: 6900, stock: 45, minStock: 10 }],
  },
];

const people = [
  ['Camila Ribeiro', 'São Paulo', 'SP', '01310100', 'Avenida Paulista', 'Bela Vista'],
  ['Rafael Moura', 'Rio de Janeiro', 'RJ', '22041001', 'Rua Barata Ribeiro', 'Copacabana'],
  ['Juliana Prado', 'Belo Horizonte', 'MG', '30130010', 'Avenida Afonso Pena', 'Centro'],
  ['Bruno Teixeira', 'Curitiba', 'PR', '80020310', 'Rua XV de Novembro', 'Centro'],
  ['Larissa Gomes', 'Porto Alegre', 'RS', '90010150', 'Rua dos Andradas', 'Centro Histórico'],
  ['Thiago Almeida', 'Salvador', 'BA', '40140130', 'Avenida Sete de Setembro', 'Vitória'],
  ['Mariana Costa', 'Florianópolis', 'SC', '88015200', 'Rua Felipe Schmidt', 'Centro'],
  ['Pedro Henrique Lima', 'Recife', 'PE', '50030230', 'Rua da Aurora', 'Boa Vista'],
  ['Beatriz Fernandes', 'Campinas', 'SP', '13015001', 'Rua Barão de Jaguara', 'Centro'],
  ['Lucas Carvalho', 'Niterói', 'RJ', '24020085', 'Rua da Conceição', 'Centro'],
  ['Aline Souza', 'Goiânia', 'GO', '74015010', 'Avenida Goiás', 'Setor Central'],
  ['Gabriel Martins', 'Santos', 'SP', '11010001', 'Rua XV de Novembro', 'Centro'],
] as const;

const emailOf = (name: string) =>
  `${name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]+/g, '.')}@exemplo.com`;

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
try {
  const stores = app.get<Model<Store>>(getModelToken(STORE_MODEL));
  const store = await stores.findOne({ slug }).lean();
  if (!store) throw new Error(`Loja "${slug}" não encontrada.`);
  const storeId = String(store._id);

  const orderModel = app.get<Model<Order>>(getModelToken(ORDER_MODEL));
  if (await orderModel.countDocuments({ storeId })) {
    throw new Error(`A loja "${slug}" já tem pedidos; os dados de exemplo só entram numa loja sem pedidos.`);
  }
  const owner = await app
    .get<Model<Membership>>(getModelToken(MEMBERSHIP_MODEL))
    .findOne({ storeId, role: 'owner' })
    .lean();
  if (!owner) throw new Error(`A loja "${slug}" não tem dona cadastrada.`);
  const ownerId = String(owner.userId);

  // 1. Catálogo: cria só os produtos que faltam (pelo nome).
  const products = app.get(ProductsService);
  const productModel = app.get<Model<Product>>(getModelToken(PRODUCT_MODEL));
  let createdProducts = 0;
  for (const p of catalog) {
    if (await productModel.exists({ storeId, name: p.name })) continue;
    await products.create(storeId, ownerId, { categoryIds: [], images: [], featured: false, subscription: false, ...p } as CreateProductDto);
    createdProducts += 1;
  }

  // 2. Tudo o que está à venda entra no sorteio dos pedidos.
  const active = await productModel.find({ storeId, status: 'active' }).select('_id name').lean();
  const variants: { id: string; product: string }[] = [];
  for (const p of active) {
    const full = await products.get(storeId, String(p._id));
    for (const v of full.variants) if (v.active) variants.push({ id: v.id, product: p.name });
  }
  const accessories = variants.filter((v) => v.product.startsWith('Estojo'));
  const glasses = variants.filter((v) => !v.product.startsWith('Estojo'));

  // 3. Cupons de exemplo: um de boas-vindas, um de frete, uma campanha e um que já acabou.
  const now = Date.now();
  const coupons = app.get(CouponsService);
  const demoCoupons = [
    { code: 'BEMVINDA10', type: 'percent', value: 10, firstOrderOnly: true, description: 'Boas-vindas no Instagram' },
    { code: 'FRETEGRATIS', type: 'free_shipping', minSubtotalCents: 29900, description: 'Frete grátis acima de R$ 299' },
    { code: 'VERAO15', type: 'percent', value: 15, maxUses: 40, endsAt: new Date(now + 20 * 86_400_000), description: 'Campanha de verão' },
    { code: 'BLACK50', type: 'fixed', value: 5000, endsAt: new Date(now - 6 * 86_400_000), active: true, description: 'Black Friday' },
  ] as const;
  for (const c of demoCoupons) await coupons.create(storeId, c).catch(() => {}); // já existe: segue
  const codes = ['BEMVINDA10', 'FRETEGRATIS', 'VERAO15'];

  // 4. Pedidos dos últimos 30 dias, do mais antigo ao mais novo.
  const orders = app.get(OrdersService);
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;
  // Um terço nos dois últimos dias, para ter pedido esperando pagamento e envio.
  const plan = Array.from({ length: 34 }, (_, i) => rand() * (i < 11 ? 2.2 : 30))
    .map((daysAgo) => {
      const d = new Date(now - daysAgo * DAY);
      d.setHours(between(8, 22), between(0, 59), between(0, 59), 0);
      return d.getTime() > now - 10 * 60_000 ? new Date(now - between(15, 90) * 60_000) : d;
    })
    .sort((a, b) => a.getTime() - b.getTime());

  // Alguns clientes voltam a comprar.
  const regulars = people.slice(0, 4);
  const counts: Record<string, number> = {};
  let skipped = 0;

  for (const placedAt of plan) {
    const [name, city, state, zip, street, district] = rand() < 0.35 ? pick(regulars) : pick(people);
    const items: { variantId: string; quantity: number }[] = [{ variantId: pick(glasses).id, quantity: rand() < 0.15 ? 2 : 1 }];
    if (rand() < 0.4 && accessories.length) items.push({ variantId: pick(accessories).id, quantity: 1 });
    const method = rand() < 0.6 ? 'pix' : 'card';
    const input: CreateOrderInput = {
      customer: {
        name,
        email: emailOf(name),
        phone: `${between(11, 99)}9${between(1000, 9999)}${between(1000, 9999)}`,
        marketingOptIn: rand() < 0.5,
      },
      address: { recipient: name, zip, street, number: String(between(10, 2400)), district, city, state },
      items,
      shippingCents: pick([0, 1890, 2290, 2690, 3190]),
      payment: { method, installments: method === 'card' ? pick([1, 2, 3, 3, 6]) : 1 },
      shipping: pick([
        { carrier: 'Correios', service: 'PAC', deadlineDays: 7 },
        { carrier: 'Correios', service: 'SEDEX', deadlineDays: 2 },
        { carrier: 'Jadlog', service: '.Package', deadlineDays: 5 },
      ]),
      customerNote: rand() < 0.12 ? pick(['É presente, pode tirar o preço?', 'Entregar na portaria.', 'Pode mandar junto um cartão?']) : '',
    };

    if (rand() < 0.35) input.couponCode = pick(codes);

    let order;
    try {
      order = await orders.create(storeId, input, { at: placedAt }).catch((err: unknown) => {
        // Cupom fora das regras para este cliente (ex.: não é a primeira compra): compra sem ele.
        if (!input.couponCode) throw err;
        return orders.create(storeId, { ...input, couponCode: undefined }, { at: placedAt });
      });
    } catch {
      skipped += 1; // sem estoque daquele item: segue para o próximo
      continue;
    }

    // Até onde o pedido andou depende da idade dele.
    const age = (now - placedAt.getTime()) / DAY;
    const t = (ms: number) => new Date(placedAt.getTime() + ms);
    const until = (ms: number) => placedAt.getTime() + ms < now;
    const by = { userId: ownerId };
    let status = 'pending';

    if (age > 1 && rand() < 0.05) {
      await orders.changeStatus(storeId, order.id, { status: 'canceled', note: method === 'pix' ? 'Pix expirou sem pagamento' : 'Pagamento recusado pelo cartão' }, { at: t(DAY), userId: null });
      status = 'canceled';
    } else if (age > 0.5 || rand() < 0.4) {
      const paidAfter = between(2, 40) * 60_000;
      if (until(paidAfter)) {
        await orders.markPaid(storeId, order.id, { at: t(paidAfter) });
        status = 'paid';
        if (age > 3 && rand() < 0.03) {
          await orders.changeStatus(storeId, order.id, { status: 'canceled', note: 'Cliente pediu o cancelamento' }, { at: t(5 * HOUR), ...by });
          status = 'canceled';
        } else {
          if (until(4 * HOUR) && (age > 1.6 || (age > 0.4 && rand() < 0.5))) {
            await orders.changeStatus(storeId, order.id, { status: 'preparing', note: '' }, { at: t(4 * HOUR), ...by });
            status = 'preparing';
          }
          if (until(DAY) && age > 1.6) {
            const tracking = `${pick(['QB', 'QC', 'OY'])}${between(100000000, 999999999)}BR`;
            await orders.changeStatus(storeId, order.id, { status: 'shipped', trackingCode: tracking, note: '' }, { at: t(DAY), ...by });
            status = 'shipped';
          }
          if (until(6 * DAY) && age > 6.5 && rand() < 0.92) {
            await orders.changeStatus(storeId, order.id, { status: 'delivered', note: '' }, { at: t(6 * DAY), ...by });
            status = 'delivered';
          }
        }
      }
    }
    counts[status] = (counts[status] ?? 0) + 1;
  }

  console.log(`Loja: ${store.name} (${slug})`);
  console.log(`Produtos novos: ${createdProducts}`);
  console.log(`Pedidos: ${Object.values(counts).reduce((a, b) => a + b, 0)} ${JSON.stringify(counts)}${skipped ? ` · ${skipped} sem estoque, pulados` : ''}`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await app.close();
}
