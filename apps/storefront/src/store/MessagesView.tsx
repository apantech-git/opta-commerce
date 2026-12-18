'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import type { ChatTopic, StoreConversation, StoreMessage, StoreThread } from '@/lib/account';
import { withStore } from './AuthView';
import { Field } from './Field';

const TZ = 'America/Sao_Paulo';
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: TZ });
const time = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: TZ });

function when(iso: string) {
  const today = new Date().toISOString();
  return dayKey(iso) === dayKey(today) ? `hoje, ${time(iso)}` : shortDate(iso);
}

function dayLabel(iso: string) {
  const now = new Date();
  if (dayKey(iso) === dayKey(now.toISOString())) return 'Hoje';
  if (dayKey(iso) === dayKey(new Date(now.getTime() - 86_400_000).toISOString())) return 'Ontem';
  return new Date(iso).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ });
}

const TOPICS: { value: ChatTopic; label: string }[] = [
  { value: 'duvida', label: 'Dúvida' },
  { value: 'pedido', label: 'Sobre um pedido' },
  { value: 'ajuda', label: 'Preciso de ajuda' },
  { value: 'sugestao', label: 'Sugestão' },
];

type ApiFail = { message?: string; fields?: Record<string, string> };

/** Fale com a loja: as conversas do cliente e o formulário de mensagem nova. */
export function MessagesView({
  slug,
  storeName,
  email,
  conversations,
  orders,
  startOpen,
  presetOrder,
}: {
  slug: string;
  storeName: string;
  email: string;
  conversations: StoreConversation[];
  orders: { number: number; placedAt: string }[];
  startOpen: boolean;
  presetOrder: number | null;
}) {
  const [open, setOpen] = useState(startOpen);
  const unread = conversations.filter((c) => c.unread > 0).length;

  return (
    <div className="sp-chat">
      <header className="sp-page-head">
        <div>
          <h1>Fale com a loja</h1>
          <p>
            Dúvidas, ajuda com um pedido ou sugestões: a {storeName} responde por aqui, e você recebe um aviso em {email}.
          </p>
        </div>
        {!open && (
          <button type="button" className="sp-btn" onClick={() => setOpen(true)}>
            Nova mensagem
          </button>
        )}
      </header>

      <div className="sp-chat-grid">
        {open && (
          <NewMessage
            slug={slug}
            storeName={storeName}
            orders={orders}
            presetOrder={presetOrder}
            onCancel={conversations.length ? () => setOpen(false) : undefined}
          />
        )}

        {conversations.length > 0 && (
          <section className="sp-chat-list" aria-labelledby="chat-list-title">
            <h2 id="chat-list-title">
              Suas conversas
              {unread > 0 && <span className="sp-chat-count">{unread === 1 ? '1 resposta nova' : `${unread} com resposta nova`}</span>}
            </h2>
            <ul>
              {conversations.map((c) => (
                <li key={c.id}>
                  <Link href={withStore(`/mensagens/${c.id}`, slug)} className="sp-chat-row" data-unread={c.unread > 0 || undefined}>
                    <span className="sp-chat-row-main">
                      <strong>{c.subject}</strong>
                      <span>
                        {c.lastMessageFrom === 'store' ? `${storeName}: ` : 'Você: '}
                        {c.lastMessagePreview}
                      </span>
                    </span>
                    <span className="sp-chat-row-side">
                      <time dateTime={c.lastMessageAt}>{when(c.lastMessageAt)}</time>
                      {c.unread > 0 ? (
                        <span className="sp-chat-badge">{c.unread === 1 ? 'Nova resposta' : `${c.unread} novas`}</span>
                      ) : c.status === 'closed' ? (
                        <span className="sp-chat-state">Encerrada</span>
                      ) : c.lastMessageFrom === 'customer' ? (
                        <span className="sp-chat-state">Aguardando a loja</span>
                      ) : null}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

function NewMessage({
  slug,
  storeName,
  orders,
  presetOrder,
  onCancel,
}: {
  slug: string;
  storeName: string;
  orders: { number: number; placedAt: string }[];
  presetOrder: number | null;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const groupId = useId();
  const hasPreset = presetOrder != null && orders.some((o) => o.number === presetOrder);
  const [topic, setTopic] = useState<ChatTopic>(hasPreset ? 'pedido' : 'duvida');
  const [order, setOrder] = useState(hasPreset ? String(presetOrder) : orders[0] ? String(orders[0].number) : '');
  const [subject, setSubject] = useState(hasPreset ? `Pedido #${presetOrder}` : '');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const missing: Record<string, string> = {};
    if (subject.trim().length < 3) missing.subject = 'Escreva o assunto.';
    if (!text.trim()) missing.text = 'Escreva a mensagem.';
    setFields(missing);
    setError('');
    if (Object.keys(missing).length) return;
    setBusy(true);
    try {
      const res = await fetch(withStore('/api/mensagens', slug), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          topic,
          subject: subject.trim(),
          text: text.trim(),
          orderNumber: topic === 'pedido' && order ? Number(order) : null,
        }),
      });
      const body = (await res.json().catch(() => null)) as (StoreThread & ApiFail) | null;
      if (!res.ok || !body?.conversation) {
        setFields(body?.fields ?? {});
        setError(body?.message ?? 'Não foi possível enviar agora. Tente de novo.');
        setBusy(false);
        return;
      }
      router.push(withStore(`/mensagens/${body.conversation.id}`, slug));
    } catch {
      setError('Não foi possível enviar agora. Confira a conexão e tente de novo.');
      setBusy(false);
    }
  }

  return (
    <form className="sp-chat-new" onSubmit={onSubmit} noValidate aria-labelledby="chat-new-title">
      <h2 id="chat-new-title">Nova mensagem</h2>
      {error && (
        <p className="sp-form-error" role="alert">
          {error}
        </p>
      )}
      <fieldset className="sp-chat-topics">
        <legend id={groupId}>Sobre o quê?</legend>
        {TOPICS.map((t) => (
          <label key={t.value} data-checked={topic === t.value || undefined}>
            <input
              type="radio"
              name="topic"
              value={t.value}
              checked={topic === t.value}
              onChange={() => {
                setTopic(t.value);
                if (t.value === 'pedido' && order && !subject) setSubject(`Pedido #${order}`);
              }}
            />
            {t.label}
          </label>
        ))}
      </fieldset>
      {topic === 'pedido' &&
        (orders.length ? (
          <Field label="Pedido" error={fields.orderNumber}>
            {(p) => (
              <select
                {...p}
                value={order}
                onChange={(e) => {
                  if (subject === `Pedido #${order}`) setSubject(`Pedido #${e.target.value}`);
                  setOrder(e.target.value);
                }}
              >
                {orders.map((o) => (
                  <option key={o.number} value={o.number}>
                    Pedido #{o.number}, {shortDate(o.placedAt)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        ) : (
          <p className="sp-field-hint">Você ainda não tem pedidos com esta conta. Escreva o número do pedido na mensagem, se tiver.</p>
        ))}
      <Field label="Assunto" error={fields.subject}>
        {(p) => <input {...p} value={subject} maxLength={120} onChange={(e) => setSubject(e.target.value)} placeholder="Ex.: Prazo de entrega" />}
      </Field>
      <Field label="Mensagem" error={fields.text} hint={`A ${storeName} responde por aqui e você recebe um aviso no e-mail.`}>
        {(p) => <textarea {...p} rows={6} value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} placeholder="Escreva com detalhes para a loja ajudar mais rápido." />}
      </Field>
      <div className="sp-chat-actions">
        {onCancel && (
          <button type="button" className="sp-link-btn" onClick={onCancel} disabled={busy}>
            Cancelar
          </button>
        )}
        <button type="submit" className="sp-btn" disabled={busy}>
          {busy ? 'Enviando…' : 'Enviar mensagem'}
        </button>
      </div>
    </form>
  );
}

/** Uma conversa: mensagens e a caixa de resposta. Atualiza sozinha enquanto a aba está aberta. */
export function ThreadView({ slug, storeName, initial }: { slug: string; storeName: string; initial: StoreThread }) {
  const [thread, setThread] = useState(initial);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const inputId = useId();
  const c = thread.conversation;
  const count = thread.messages.length;
  const first = useRef(true);

  useEffect(() => {
    // Ao abrir, desce até o fim sem animação; depois, só quando chega mensagem nova.
    end.current?.scrollIntoView({ block: 'nearest', behavior: first.current ? 'instant' : 'smooth' });
    first.current = false;
  }, [count]);

  useEffect(() => {
    const timer = window.setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      const res = await fetch(withStore(`/api/mensagens/${c.id}`, slug), { cache: 'no-store' }).catch(() => null);
      if (res?.ok) setThread((await res.json()) as StoreThread);
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [c.id, slug]);

  async function send(e?: FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(withStore(`/api/mensagens/${c.id}`, slug), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: body }),
      });
      const next = (await res.json().catch(() => null)) as (StoreThread & ApiFail) | null;
      if (!res.ok || !next?.conversation) throw new Error(next?.message ?? '');
      setThread(next);
      setText('');
    } catch (err) {
      setError((err as Error).message || 'Não foi possível enviar agora. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  }

  return (
    <div className="sp-chat sp-chat-thread">
      <header className="sp-page-head">
        <div>
          <Link href={withStore('/mensagens', slug)} className="sp-back">
            ← Suas conversas
          </Link>
          <h1>{c.subject}</h1>
          <p>
            {c.topicLabel}
            {c.orderNumber ? `, pedido #${c.orderNumber}` : ''}
            {c.status === 'closed' ? '. A loja encerrou esta conversa: se responder, ela reabre.' : `. Conversa com a ${storeName}.`}
          </p>
        </div>
      </header>

      <div className="sp-chat-messages" aria-live="polite">
        {thread.messages.map((m, i) => (
          <Bubble key={m.id} m={m} showDay={i === 0 || dayKey(thread.messages[i - 1]!.createdAt) !== dayKey(m.createdAt)} />
        ))}
        {c.lastMessageFrom === 'customer' && <p className="sp-chat-wait">A {storeName} foi avisada e responde por aqui. Você recebe um e-mail quando chegar a resposta.</p>}
        <div ref={end} />
      </div>

      <form className="sp-chat-reply" onSubmit={send}>
        {error && (
          <p className="sp-form-error" role="alert">
            {error}
          </p>
        )}
        <label htmlFor={inputId} className="sp-sr-only">
          Sua mensagem
        </label>
        <textarea
          id={inputId}
          rows={3}
          maxLength={4000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          placeholder={`Escrever para a ${storeName}…`}
        />
        <div className="sp-chat-actions">
          <span className="sp-field-hint">Enter envia, Shift+Enter pula linha.</span>
          <button type="submit" className="sp-btn" disabled={busy || !text.trim()}>
            {busy ? 'Enviando…' : 'Enviar'}
          </button>
        </div>
      </form>
    </div>
  );
}

function Bubble({ m, showDay }: { m: StoreMessage; showDay: boolean }) {
  return (
    <>
      {showDay && (
        <p className="sp-chat-day">
          <span>{dayLabel(m.createdAt)}</span>
        </p>
      )}
      <article className="sp-chat-bubble" data-mine={m.mine || undefined}>
        <header>
          <strong>{m.mine ? 'Você' : m.authorName}</strong>
          <time dateTime={m.createdAt}>{time(m.createdAt)}</time>
        </header>
        <p>{m.text}</p>
      </article>
    </>
  );
}
