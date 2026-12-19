import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DemoInstagramClient, InstagramClient, InstagramError } from '../src/social/instagram.client.js';
import { bearer, signup, startTestApp, type TestApp } from './helpers.js';

/** A conta de demonstração, com chave para simular token vencido e outra conta. */
class FakeInstagram extends DemoInstagramClient {
  expired = false;
  profileId = '17841400000000001';
  override async profile() {
    if (this.expired) throw new InstagramError('O acesso ao Instagram venceu ou foi removido. Conecte a conta de novo.', 401, true);
    return { ...(await super.profile()), id: this.profileId };
  }
}

describe('redes sociais (Instagram)', () => {
  let t: TestApp;
  const ig = new FakeInstagram();
  let owner: Awaited<ReturnType<typeof signup>>;

  beforeAll(async () => {
    t = await startTestApp({}, [{ provide: InstagramClient, useValue: ig }]);
    owner = await signup(t, 'insta');
  });
  afterAll(async () => {
    await t?.close();
  });

  const as = (token = owner.token) => bearer(token);
  /** Começa a conexão e segue a volta do Instagram, como o navegador faria. */
  async function connect(token = owner.token) {
    const { body } = await t.http().post('/v1/social/instagram/connect').set(as(token)).expect(200);
    const url = new URL(body.url);
    const res = await t.http().get(`${url.pathname}${url.search}`).expect(302);
    return new URL(res.headers.location!);
  }

  it('começa sem conta conectada', async () => {
    const res = await t.http().get('/v1/social/instagram').set(as()).expect(200);
    expect(res.body).toMatchObject({ available: true, account: null });
    await t.http().get('/v1/social/instagram/overview').set(as()).expect(404);
  });

  it('recusa a volta com código de outra sessão ou negada', async () => {
    const bad = await t.http().get('/v1/public/instagram/callback?code=x&state=forjado.assinatura').expect(302);
    expect(bad.headers.location).toContain('erro=expirou');
    const { body } = await t.http().post('/v1/social/instagram/connect').set(as()).expect(200);
    const state = new URL(body.url).searchParams.get('state')!;
    const denied = await t.http().get(`/v1/public/instagram/callback?error=access_denied&error_reason=user_denied&state=${encodeURIComponent(state)}`).expect(302);
    expect(denied.headers.location).toContain('erro=negado');
  });

  it('conecta, guarda o token criptografado e volta ao painel', async () => {
    const back = await connect();
    expect(back.pathname).toBe('/redes-sociais');
    expect(back.searchParams.get('conectado')).toBe('1');
    const res = await t.http().get('/v1/social/instagram').set(as()).expect(200);
    expect(res.body.account).toMatchObject({ username: 'loja.demonstracao', followersCount: 4826, status: 'active', canModerate: true });
    const raw = await t.app.get<Connection>(getConnectionToken()).collection('social_accounts').findOne({});
    expect(JSON.stringify(raw)).not.toContain('demo-token');
    expect(JSON.stringify(res.body)).not.toMatch(/token/i);
  });

  it('mostra os números do período, os posts e o retrato de seguidores', async () => {
    const res = await t.http().get('/v1/social/instagram/overview?days=7').set(as()).expect(200);
    expect(res.body).toMatchObject({ days: 7, followers: { count: 4826 } });
    expect(res.body.totals.reach).toBeGreaterThan(0);
    expect(res.body.reachByDay).toHaveLength(7);
    expect(res.body.followers.series).toHaveLength(1);
    await t.http().get('/v1/social/instagram/overview?days=90').set(as()).expect(422);

    const media = await t.http().get('/v1/social/instagram/media').set(as()).expect(200);
    expect(media.body.items.length).toBeGreaterThan(5);
    expect(media.body.items[0]).toMatchObject({ id: 'demo-media-1', comments: 3, insights: { reach: expect.any(Number) } });
  });

  it('responde, oculta e apaga comentários', async () => {
    const list = await t.http().get('/v1/social/instagram/media/demo-media-1/comments').set(as()).expect(200);
    expect(list.body.items).toHaveLength(3);
    await t.http().post('/v1/social/instagram/comments/demo-c1/replies').set(as()).send({ message: 'Temos sim! Prata e preto.' }).expect(201);
    await t.http().post('/v1/social/instagram/comments/demo-c2/replies').set(as()).send({ message: '   ' }).expect(422);
    await t.http().post('/v1/social/instagram/comments/demo-c3/hide').set(as()).send({ hidden: true }).expect(200);
    await t.http().delete('/v1/social/instagram/comments/demo-c2').set(as()).expect(204);
    const after = await t.http().get('/v1/social/instagram/media/demo-media-1/comments').set(as()).expect(200);
    expect(after.body.items.map((c: { id: string }) => c.id)).toEqual(['demo-c1', 'demo-c3']);
    expect(after.body.items[0].replies[0].text).toBe('Temos sim! Prata e preto.');
    expect(after.body.items[1].hidden).toBe(true);
  });

  it('a mesma conta do Instagram não entra em duas lojas, e cada loja só vê a sua', async () => {
    const other = await signup(t, 'outra-insta');
    const back = await connect(other.token);
    expect(back.searchParams.get('erro')).toBe('outra-loja');
    const res = await t.http().get('/v1/social/instagram').set(as(other.token)).expect(200);
    expect(res.body.account).toBeNull();
  });

  it('token vencido pede para reconectar, no sino também', async () => {
    ig.expired = true;
    const res = await t.http().get('/v1/social/instagram/overview?days=30').set(as()).expect(409);
    expect(res.body.code).toBe('INSTAGRAM_EXPIRED');
    const status = await t.http().get('/v1/social/instagram').set(as()).expect(200);
    expect(status.body.account.status).toBe('expired');
    const notices = await t.http().get('/v1/notifications').set(as()).expect(200);
    expect(notices.body.items.map((n: { id: string }) => n.id)).toContain('instagram-expired:loja.demonstracao');
    ig.expired = false;
    await connect();
    expect((await t.http().get('/v1/social/instagram').set(as()).expect(200)).body.account.status).toBe('active');
  });

  it('desconecta e apaga o histórico', async () => {
    await t.http().delete('/v1/social/instagram').set(as()).expect(204);
    expect((await t.http().get('/v1/social/instagram').set(as()).expect(200)).body.account).toBeNull();
    expect(await t.app.get<Connection>(getConnectionToken()).collection('social_snapshots').countDocuments()).toBe(0);
  });
});
