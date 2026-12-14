import { defaultAppearance } from '@opta/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, createProduct, signup, startTestApp, type TestApp } from './helpers.js';

describe('aparência da loja', () => {
  let t: TestApp;
  let token: string;
  let slug: string;

  const png = async (color: string) => {
    const sharp = (await import('sharp')).default;
    return sharp({ create: { width: 400, height: 200, channels: 3, background: color } }).png().toBuffer();
  };
  const upload = async (tk: string, color = '#336699') =>
    (await t.http().post('/v1/uploads/images').set(bearer(tk)).attach('file', await png(color), 'x.png').expect(201)).body as { id: string; url: string };
  const put = (body: object, status = 200, tk = token) => t.http().put('/v1/store/appearance').set(bearer(tk)).send(body).expect(status);

  beforeAll(async () => {
    t = await startTestApp();
    const s = await signup(t, 'aparencia');
    token = s.token;
    slug = (await t.http().get('/v1/store').set(bearer(token)).expect(200)).body.slug;
  });
  afterAll(async () => {
    await t?.close();
  });

  it('começa no padrão e salva modelo, cores, textos e imagens', async () => {
    const start = await t.http().get('/v1/store/appearance').set(bearer(token)).expect(200);
    expect(start.body).toMatchObject({ template: 'editorial', saved: false, logoUrl: null });

    const logo = await upload(token, '#111111');
    const banner = await upload(token, '#cccccc');
    const body = {
      ...defaultAppearance('impacto'),
      logoImageId: logo.id,
      bannerImageId: banner.id,
      colors: { primary: '#1636C9', accent: '#a6f000', background: '#ffffff', text: '#0b1033' },
      intro: { enabled: false, animation: 'curtain', text: 'Bem-vindo', background: 'background', seconds: 3.5 },
    };
    const saved = await put(body);
    expect(saved.body).toMatchObject({ template: 'impacto', saved: true, logoUrl: logo.url, bannerUrl: banner.url });
    expect(saved.body.colors.primary).toBe('#1636c9');
    expect(saved.body.intro).toEqual(body.intro);

    // A foto em uso como logo não pode ser apagada.
    await t.http().delete(`/v1/uploads/images/${logo.id}`).set(bearer(token)).expect(409);
  });

  it('valida cores, textos, modelo e fotos de outra loja', async () => {
    const base = defaultAppearance('vitrine');
    expect((await put({ ...base, colors: { ...base.colors, primary: 'azul' } }, 422)).body.fields).toHaveProperty(['colors.primary']);
    await put({ ...base, texts: { ...base.texts, heroTitle: '' } }, 422);
    await put({ ...base, template: 'neon' }, 422);
    await put({ ...base, intro: { ...base.intro, animation: 'giro' } }, 422);
    await put({ ...base, intro: { ...base.intro, text: 'x'.repeat(81) } }, 422);
    await put({ ...base, intro: { ...base.intro, seconds: 0.5 } }, 422);
    await put({ ...base, intro: { ...base.intro, seconds: 4.5 } }, 422);
    const { intro: _intro, ...withoutIntro } = base;
    await put(withoutIntro, 422);

    const other = await signup(t, 'outra');
    const foreign = await upload(other.token);
    await put({ ...base, logoImageId: foreign.id }, 422);
  });

  it('a loja pública recebe a aparência e só os produtos ativos', async () => {
    await createProduct(t, token, { name: 'Ativo na vitrine' });
    await createProduct(t, token, { name: 'Rascunho escondido', status: 'draft' });
    const pub = await t.http().get(`/v1/public/storefront/${slug}`).expect(200);
    expect(pub.body.store).toMatchObject({ slug });
    expect(pub.body.appearance.template).toBe('impacto');
    expect(pub.body.appearance).not.toHaveProperty('saved');
    expect(pub.body.appearance.intro).toMatchObject({ enabled: false, animation: 'curtain', text: 'Bem-vindo' });
    const names = pub.body.products.map((p: { name: string }) => p.name);
    expect(names).toContain('Ativo na vitrine');
    expect(names).not.toContain('Rascunho escondido');
    expect(pub.body.products[0]).toMatchObject({ priceCents: 24990, inStock: true, options: [{ name: 'Armação', count: 2 }] });

    await t.http().get('/v1/public/storefront/nao-existe-essa-loja').expect(404);
  });
});
