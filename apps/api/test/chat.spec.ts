import { PasswordHasher } from '@nestjs/authentication';
import { getModelToken } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ChatService } from '../src/chat/chat.js';
import { brDateTime } from '../src/mail/chat-email.js';
import { Mailer, type MailMessage } from '../src/mail/mailer.js';
import { USER_MODEL, type User } from '../src/users/user.schema.js';
import { bearer, signup, startTestApp, type TestApp } from './helpers.js';

/** Guarda os e-mails em vez de enviar. */
class FakeMailer extends Mailer {
  sent: MailMessage[] = [];
  async send(m: MailMessage) {
    this.sent.push(m);
  }
}

describe('mensagens (cliente ↔ loja ↔ Opta)', () => {
  let t: TestApp;
  const mailer = new FakeMailer();
  let chat: ChatService;
  let ana: Awaited<ReturnType<typeof signup>>;
  let bia: Awaited<ReturnType<typeof signup>>;
  let anaSlug = '';
  let customer = '';
  let other = '';
  let admin = '';

  const acc = (path: string, slug = anaSlug) => `/v1/public/storefront/${slug}/account${path}`;
  const sent = async () => {
    await chat.lastDelivery;
    return mailer.sent;
  };

  async function customerSession(email: string, name: string) {
    const res = await t
      .http()
      .post(acc('/signup'))
      .send({ name, email, password: 'senha-cliente-123', acceptTerms: true })
      .expect(201);
    return res.body.token as string;
  }

  beforeAll(async () => {
    t = await startTestApp({}, [{ provide: Mailer, useValue: mailer }]);
    chat = t.app.get(ChatService);
    ana = await signup(t, 'ana');
    bia = await signup(t, 'bia');
    anaSlug = (await t.http().get('/v1/auth/me').set(bearer(ana.token)).expect(200)).body.store.slug;
    customer = await customerSession('maria@cliente.test', 'Maria Souza');
    other = await customerSession('joao@cliente.test', 'João Lima');

    const users: Model<User> = t.app.get(getModelToken(USER_MODEL));
    await users.create({
      email: 'suporte@opta.test',
      name: 'Equipe Opta',
      passwordHash: await t.app.get(PasswordHasher).hash('senha-master-123'),
      platformRole: 'admin',
    });
    admin = (await t.http().post('/v1/auth/login').send({ email: 'suporte@opta.test', password: 'senha-master-123' }).expect(200)).body.accessToken;
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(() => {
    mailer.sent = [];
  });

  it('cliente precisa estar logado no site', async () => {
    await t.http().get(acc('/conversations')).expect(401);
    await t.http().post(acc('/conversations')).send({ topic: 'duvida', subject: 'Prazo', text: 'Oi' }).expect(401);
  });

  it('cliente abre conversa, a loja recebe no painel e por e-mail', async () => {
    const started = (
      await t
        .http()
        .post(acc('/conversations'))
        .set('x-customer-session', customer)
        .send({ topic: 'duvida', subject: 'Prazo de entrega para Campinas', text: 'Olá! Quanto tempo leva para chegar em Campinas?' })
        .expect(201)
    ).body;
    expect(started.conversation).toMatchObject({ channel: 'customer', subject: 'Prazo de entrega para Campinas', status: 'open', topicLabel: 'Dúvida' });
    expect(started.conversation.customer).toBeNull();
    expect(started.messages).toEqual([expect.objectContaining({ from: 'customer', mine: true, authorName: 'Maria Souza' })]);

    // E-mail para os donos (a loja não tem e-mail de contato), com quem mandou, quando e o texto.
    const mails = await sent();
    expect(mails).toHaveLength(1);
    expect(mails[0]!.to).toEqual([ana.email]);
    expect(mails[0]!.subject).toBe('Nova mensagem de Maria Souza: Prazo de entrega para Campinas');
    expect(mails[0]!.text).toContain('De: Maria Souza <maria@cliente.test>');
    expect(mails[0]!.text).toContain('Quanto tempo leva para chegar em Campinas?');
    expect(mails[0]!.text).toMatch(/Enviada em: \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2} \(horário de Brasília\)/);
    expect(mails[0]!.text).toContain(`/mensagens/${started.conversation.id}`);

    // Painel da loja: caixa de clientes, com 1 não lida.
    const inbox = (await t.http().get('/v1/chat').set(bearer(ana.token)).expect(200)).body;
    expect(inbox.total).toBe(1);
    expect(inbox.unread).toEqual({ customers: 1, support: 0, total: 1 });
    expect(inbox.items[0]).toMatchObject({ unread: 1, customer: { name: 'Maria Souza', email: 'maria@cliente.test' } });
    const notices = (await t.http().get('/v1/notifications').set(bearer(ana.token)).expect(200)).body.items;
    expect(notices.map((n: { title: string }) => n.title)).toContain('1 conversa de cliente sem resposta');

    // Abrir zera as não lidas; a outra loja não vê a conversa.
    await t.http().get(`/v1/chat/${started.conversation.id}`).set(bearer(ana.token)).expect(200);
    expect((await t.http().get('/v1/chat/unread').set(bearer(ana.token)).expect(200)).body.total).toBe(0);
    await t.http().get(`/v1/chat/${started.conversation.id}`).set(bearer(bia.token)).expect(404);
    expect((await t.http().get('/v1/chat').set(bearer(bia.token)).expect(200)).body.total).toBe(0);
  });

  it('loja responde: o cliente vê com o nome da loja e recebe e-mail; outro cliente não vê', async () => {
    const list = (await t.http().get(acc('/conversations')).set('x-customer-session', customer).expect(200)).body.items;
    const id = list[0].id as string;

    const thread = (await t.http().post(`/v1/chat/${id}/messages`).set(bearer(ana.token)).send({ text: 'Oi, Maria! Chega em 2 dias úteis.' }).expect(201)).body;
    expect(thread.messages.at(-1)).toMatchObject({ from: 'store', mine: true, authorName: `Dona ${ana.email.split('@')[0]}` });

    const mails = await sent();
    expect(mails).toHaveLength(1);
    expect(mails[0]!.to).toEqual(['maria@cliente.test']);
    expect(mails[0]!.fromName).toMatch(/^Loja /);
    expect(mails[0]!.text).toContain('Chega em 2 dias úteis.');
    expect(mails[0]!.text).toContain(`/mensagens/${id}?loja=${anaSlug}`);

    // Segunda resposta sem o cliente ter lido: não manda outro e-mail.
    await t.http().post(`/v1/chat/${id}/messages`).set(bearer(ana.token)).send({ text: 'Qualquer coisa, é só chamar.' }).expect(201);
    expect(await sent()).toHaveLength(1);

    const seen = (await t.http().get(acc(`/conversations/${id}`)).set('x-customer-session', customer).expect(200)).body;
    expect(seen.messages.map((m: { authorName: string }) => m.authorName)).toEqual(['Maria Souza', expect.stringMatching(/^Loja /), expect.stringMatching(/^Loja /)]);
    expect((await t.http().get(acc('/conversations')).set('x-customer-session', customer).expect(200)).body.items[0].unread).toBe(0);

    await t.http().get(acc(`/conversations/${id}`)).set('x-customer-session', other).expect(404);
    await t.http().post(acc(`/conversations/${id}/messages`)).set('x-customer-session', other).send({ text: 'oi' }).expect(404);
  });

  it('encerrar e reabrir; mensagem nova reabre a conversa', async () => {
    const id = (await t.http().get('/v1/chat').set(bearer(ana.token)).expect(200)).body.items[0].id as string;
    const closed = (await t.http().post(`/v1/chat/${id}/close`).set(bearer(ana.token)).expect(200)).body;
    expect(closed.conversation.status).toBe('closed');
    expect((await t.http().get('/v1/chat?status=open').set(bearer(ana.token)).expect(200)).body.total).toBe(0);

    const back = (await t.http().post(acc(`/conversations/${id}/messages`)).set('x-customer-session', customer).send({ text: 'Mais uma dúvida!' }).expect(201)).body;
    expect(back.conversation.status).toBe('open');
    expect((await sent()).map((m) => m.subject)).toEqual(['Maria Souza respondeu: Prazo de entrega para Campinas']);
  });

  it('pedido citado precisa ser do cliente; texto vazio é recusado', async () => {
    const res = await t
      .http()
      .post(acc('/conversations'))
      .set('x-customer-session', customer)
      .send({ topic: 'pedido', subject: 'Meu pedido', text: 'Cadê?', orderNumber: 1001 })
      .expect(422);
    expect(res.body.fields).toHaveProperty('orderNumber');
    await t.http().post(acc('/conversations')).set('x-customer-session', customer).send({ topic: 'duvida', subject: 'Teste', text: '   ' }).expect(422);
  });

  it('loja fala com a Opta; a Opta responde pelo painel dela', async () => {
    const started = (
      await t.http().post('/v1/chat').set(bearer(ana.token)).send({ topic: 'ajuda', subject: 'Como ativo o Pix?', text: 'Não encontrei onde ativar.' }).expect(201)
    ).body;
    expect(started.conversation).toMatchObject({ channel: 'support', openedBy: { email: ana.email } });

    let mails = await sent();
    expect(mails).toHaveLength(1);
    // Sem SUPPORT_EMAIL: os administradores da plataforma.
    expect(mails[0]!.to).toEqual(['suporte@opta.test']);
    expect(mails[0]!.subject).toMatch(/^\[Loja .+\] Como ativo o Pix\?$/);
    expect(mails[0]!.text).toContain(`/admin/mensagens/${started.conversation.id}`);

    // Loja não lista nem responde pelo painel da Opta; a Opta não entra no painel da loja.
    await t.http().get('/v1/admin/chat').set(bearer(ana.token)).expect(403);
    await t.http().get('/v1/chat').set(bearer(admin)).expect(403);

    const inbox = (await t.http().get('/v1/admin/chat').set(bearer(admin)).expect(200)).body;
    expect(inbox.total).toBe(1);
    expect(inbox.unread.support).toBe(1);
    expect(inbox.items[0]).toMatchObject({ store: { slug: anaSlug }, unread: 1 });
    // A caixa da Opta não mostra conversas de clientes com as lojas.
    expect(inbox.items.every((c: { channel: string }) => c.channel === 'support')).toBe(true);

    mailer.sent = [];
    const reply = (await t.http().post(`/v1/admin/chat/${started.conversation.id}/messages`).set(bearer(admin)).send({ text: 'Em Configurações > Pagamentos.' }).expect(201)).body;
    expect(reply.messages.at(-1)).toMatchObject({ from: 'opta', mine: true });
    mails = await sent();
    expect(mails).toHaveLength(1);
    expect(mails[0]!.to).toEqual([ana.email]);
    expect(mails[0]!.subject).toBe('A Opta respondeu: Como ativo o Pix?');

    const unread = (await t.http().get('/v1/chat/unread').set(bearer(ana.token)).expect(200)).body;
    expect(unread).toMatchObject({ support: 1 });
    const notices = (await t.http().get('/v1/notifications').set(bearer(ana.token)).expect(200)).body.items;
    expect(notices.map((n: { title: string }) => n.title)).toContain('A Opta respondeu');

    // Bia não vê a conversa da Ana com a Opta.
    await t.http().get(`/v1/chat/${started.conversation.id}`).set(bearer(bia.token)).expect(404);
  });

  it('com e-mail de contato, a loja recebe nele', async () => {
    await t.http().patch('/v1/store').set(bearer(bia.token)).send({ email: 'contato@bia.test' }).expect(200);
    const biaSlug = (await t.http().get('/v1/auth/me').set(bearer(bia.token)).expect(200)).body.store.slug;
    const token = (
      await t
        .http()
        .post(acc('/signup', biaSlug))
        .send({ name: 'Carla', email: 'carla@cliente.test', password: 'senha-cliente-123', acceptTerms: true })
        .expect(201)
    ).body.token;
    await t.http().post(acc('/conversations', biaSlug)).set('x-customer-session', token).send({ topic: 'sugestao', subject: 'Mais cores', text: 'Tragam o azul!' }).expect(201);
    expect((await sent())[0]!.to).toEqual(['contato@bia.test']);
  });

  it('limite de conversas novas por dia', async () => {
    const token = await customerSession('limite@cliente.test', 'Limite');
    for (let i = 0; i < 5; i++) {
      await t.http().post(acc('/conversations')).set('x-customer-session', token).send({ topic: 'duvida', subject: `Dúvida ${i}`, text: 'oi' }).expect(201);
    }
    const res = await t.http().post(acc('/conversations')).set('x-customer-session', token).send({ topic: 'duvida', subject: 'Mais uma', text: 'oi' }).expect(429);
    expect(res.body.code).toBe('TOO_MANY_MESSAGES');
  });

  it('data e hora do e-mail no horário de Brasília', () => {
    expect(brDateTime(new Date('2026-12-18T13:42:00Z'))).toBe('18/12/2026 às 10:42 (horário de Brasília)');
  });
});
