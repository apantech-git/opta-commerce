import { type FormEvent, type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { Icon } from '../components/Icon.tsx'
import { Pager } from '../components/Pager.tsx'
import { Segmented } from '../components/Segmented.tsx'
import { ApiError } from '../lib/api.ts'
import {
  type ChatMessage,
  type ChatTopic,
  type Conversation,
  dayLabel,
  getThread,
  type Inbox,
  listConversations,
  refreshChatUnread,
  sameDay,
  sendMessage,
  setConversationStatus,
  shortWhen,
  startSupport,
  type Thread,
  timeOf,
  topicOptions,
} from '../lib/chat.ts'
import { stagger } from '../lib/motion.ts'
import { toast } from '../lib/toast.ts'
import { useLoad } from '../lib/useLoad.ts'
import { useSheet } from '../lib/useSheet.ts'

type Box = 'clientes' | 'opta'
type Status = 'open' | 'closed' | 'all'

const statusOptions: { value: Status; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'open', label: 'Abertas' },
  { value: 'closed', label: 'Encerradas' },
]

/** Atualiza a conversa aberta e a lista sozinhas, enquanto a aba está visível. */
const THREAD_POLL_MS = 15_000
const LIST_POLL_MS = 30_000

function usePoll(fn: () => void, ms: number, key: string) {
  const ref = useRef(fn)
  useLayoutEffect(() => {
    ref.current = fn
  })
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') ref.current()
    }, ms)
    return () => window.clearInterval(timer)
  }, [ms, key])
}

/**
 * Mensagens. Na loja: conversas com os clientes (abertas pelo site) e com a
 * Opta. Na Opta: as conversas abertas pelas lojas parceiras.
 */
export function Messages({ admin = false }: { admin?: boolean }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const box: Box = !admin && params.get('caixa') === 'opta' ? 'opta' : 'clientes'
  const rawStatus = params.get('status') as Status | null
  const status: Status = statusOptions.some((o) => o.value === rawStatus) ? rawStatus! : 'all'
  const search = params.get('busca') ?? ''
  const page = Math.max(1, Number(params.get('pagina')) || 1)
  const [typed, setTyped] = useState(search)
  const [composing, setComposing] = useState(!admin && params.get('nova') === '1')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const root = admin ? '/admin/mensagens' : '/mensagens'

  const query = JSON.stringify([admin, box, status, search, page])
  const inbox = useLoad<Inbox>(query, () => listConversations(admin, { caixa: box, status, busca: search, page }), 'Não foi possível carregar as mensagens.')
  usePoll(() => void listConversations(admin, { caixa: box, status, busca: search, page }).then(inbox.set).catch(() => {}), LIST_POLL_MS, query)

  function update(next: Record<string, string>) {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      if (v) p.set(k, v)
      else p.delete(k)
    }
    setParams(p, { replace: true })
  }

  function onType(value: string) {
    setTyped(value)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => update({ busca: value.trim(), pagina: '' }), 300)
  }

  /** Mantém os filtros na volta para a lista. */
  const listHref = (path: string) => {
    const p = new URLSearchParams(params)
    p.delete('nova')
    const s = p.toString()
    return s ? `${path}?${s}` : path
  }

  /** Troca a conversa na lista sem esperar a próxima carga (não lida zerada, última mensagem). */
  function patchRow(c: Conversation) {
    if (!inbox.data) return
    const items = inbox.data.items.map((x) => (x.id === c.id ? { ...c, store: c.store ?? x.store } : x))
    inbox.set({ ...inbox.data, items })
  }

  const unread = inbox.data?.unread
  const boxes: { value: Box; label: string }[] = [
    { value: 'clientes', label: unread?.customers ? `Clientes (${unread.customers})` : 'Clientes' },
    { value: 'opta', label: unread?.support ? `Opta (${unread.support})` : 'Opta' },
  ]

  const subtitle = admin
    ? 'Dúvidas, pedidos de ajuda e sugestões das lojas parceiras.'
    : box === 'opta'
      ? 'Sua conversa com a equipe da Opta: dúvidas, ajuda e sugestões sobre a plataforma.'
      : 'Mensagens que os clientes mandam pelo site da loja. Cada conversa nova também chega no seu e-mail.'

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <h1>Mensagens</h1>
          <p>{subtitle}</p>
        </div>
        {!admin && (
          <div className="page-head-actions">
            <button type="button" className="btn btn-primary" onClick={() => setComposing(true)}>
              <Icon name="chat" size={16} strokeWidth={2} />
              Falar com a Opta
            </button>
          </div>
        )}
      </div>

      <div className="chat reveal" style={stagger(1)} data-open={id ? '' : undefined}>
        <section className="card chat-list" aria-label="Conversas">
          {!admin && (
            <Segmented
              role="tablist"
              label="Caixa de mensagens"
              options={boxes}
              value={box}
              onChange={(v) => {
                setTyped('')
                navigate(v === 'opta' ? `${root}?caixa=opta` : root, { replace: true })
              }}
            />
          )}
          <div className="chat-list-tools">
            <label className="search">
              <Icon name="search" size={17} strokeWidth={2} />
              <span className="sr-only">Buscar conversas</span>
              <input
                type="search"
                placeholder={admin ? 'Assunto, loja ou texto' : box === 'opta' ? 'Assunto ou texto' : 'Cliente, assunto ou texto'}
                value={typed}
                onChange={(e) => onType(e.target.value)}
              />
            </label>
            <Segmented label="Situação" options={statusOptions} value={status} onChange={(v) => update({ status: v === 'all' ? '' : v, pagina: '' })} />
          </div>

          {inbox.error ? (
            <div className="form-alert" role="alert">
              <Icon name="alert" size={18} />
              {inbox.error}
            </div>
          ) : !inbox.data ? (
            <div className="loading-block">
              <span className="spinner" aria-label="Carregando" />
            </div>
          ) : inbox.data.items.length === 0 ? (
            <EmptyList admin={admin} box={box} filtered={!!search || status !== 'all'} onCompose={() => setComposing(true)} />
          ) : (
            <>
              <ul className="chat-rows">
                {inbox.data.items.map((c) => (
                  <li key={c.id}>
                    <Link
                      to={listHref(`${root}/${c.id}`)}
                      className="chat-row"
                      aria-current={c.id === id ? 'page' : undefined}
                      data-unread={c.unread > 0 || undefined}
                      data-closed={c.status === 'closed' || undefined}
                    >
                      <span className="chat-row-top">
                        <strong>{admin ? c.store?.name : c.customer?.name ?? 'Opta'}</strong>
                        <time dateTime={c.lastMessageAt}>{shortWhen(c.lastMessageAt)}</time>
                      </span>
                      <span className="chat-row-subject">{c.subject}</span>
                      <span className="chat-row-preview">
                        {c.lastMessageFrom === (admin ? 'opta' : 'store') && <span className="muted">Você: </span>}
                        {c.lastMessagePreview}
                      </span>
                      <span className="chat-row-meta">
                        <span className="chip chip-outline">{c.topicLabel}</span>
                        {c.status === 'closed' && <span className="chip chip-dashed">Encerrada</span>}
                        {c.unread > 0 && (
                          <span className="nav-badge" aria-label={`${c.unread} não ${c.unread === 1 ? 'lida' : 'lidas'}`}>
                            {c.unread}
                          </span>
                        )}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <Pager page={page} total={inbox.data.total} limit={inbox.data.limit} update={update} />
            </>
          )}
        </section>

        {id ? (
          <ThreadPane key={id} id={id} admin={admin} backHref={listHref(root)} onChange={patchRow} />
        ) : (
          <section className="card chat-thread chat-placeholder" aria-hidden="true">
            <span className="empty-icon">
              <Icon name="chat" size={26} />
            </span>
            <p>Escolha uma conversa para ler e responder.</p>
          </section>
        )}
      </div>

      {composing && (
        <NewSupportSheet
          onClose={() => {
            setComposing(false)
            if (params.get('nova')) update({ nova: '' })
          }}
          onCreated={(t) => {
            toast('Mensagem enviada para a Opta.')
            navigate(`/mensagens/${t.conversation.id}?caixa=opta`)
          }}
        />
      )}
    </>
  )
}

function EmptyList({ admin, box, filtered, onCompose }: { admin: boolean; box: Box; filtered: boolean; onCompose: () => void }) {
  if (filtered) {
    return (
      <div className="empty chat-empty">
        <h2>Nada encontrado</h2>
        <p>Nenhuma conversa com esses filtros.</p>
      </div>
    )
  }
  return (
    <div className="empty chat-empty">
      <span className="empty-icon">
        <Icon name="chat" size={26} />
      </span>
      {admin ? (
        <>
          <h2>Nenhuma mensagem das lojas</h2>
          <p>Quando uma loja falar com a Opta pelo painel, a conversa aparece aqui e chega por e-mail.</p>
        </>
      ) : box === 'opta' ? (
        <>
          <h2>Fale com a Opta por aqui</h2>
          <p>Mande dúvidas, pedidos de ajuda ou sugestões. A resposta aparece aqui e no seu e-mail.</p>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onCompose}>
            Escrever para a Opta
          </button>
        </>
      ) : (
        <>
          <h2>Nenhuma mensagem de cliente</h2>
          <p>Os clientes falam com a loja pelo link "Fale com a loja", no rodapé do site. Cada conversa nova chega aqui e no seu e-mail.</p>
        </>
      )}
    </div>
  )
}

// ---------- Conversa aberta ----------

function ThreadPane({ id, admin, backHref, onChange }: { id: string; admin: boolean; backHref: string; onChange: (c: Conversation) => void }) {
  const loaded = useLoad<Thread>(`${admin}:${id}`, () => getThread(admin, id), 'Não foi possível abrir a conversa.')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<'' | 'send' | 'status'>('')
  const [error, setError] = useState('')
  const end = useRef<HTMLDivElement>(null)
  const inputId = useId()
  const t = loaded.data
  const count = t?.messages.length ?? 0

  usePoll(() => void getThread(admin, id).then((next) => {
    loaded.set(next)
    onChange(next.conversation)
  }).catch(() => {}), THREAD_POLL_MS, id)

  useEffect(() => {
    if (t) onChange(t.conversation)
    // Só na primeira carga: depois, quem muda a conversa já avisa a lista.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t?.conversation.id])

  // Desce até a última mensagem ao abrir e quando chega mensagem nova.
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [count])

  async function send(e?: FormEvent) {
    e?.preventDefault()
    const body = text.trim()
    if (!body || busy) return
    setBusy('send')
    setError('')
    try {
      const next = await sendMessage(admin, id, body)
      loaded.set(next)
      onChange(next.conversation)
      setText('')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível enviar agora. Tente de novo.')
    } finally {
      setBusy('')
    }
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter envia; Shift+Enter quebra a linha.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void send()
    }
  }

  async function toggleStatus() {
    if (!t) return
    const next = t.conversation.status === 'open' ? 'closed' : 'open'
    setBusy('status')
    try {
      const updated = await setConversationStatus(admin, id, next)
      loaded.set(updated)
      onChange(updated.conversation)
      toast(next === 'closed' ? 'Conversa encerrada.' : 'Conversa reaberta.')
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Não foi possível mudar a conversa agora.')
    } finally {
      setBusy('')
    }
  }

  if (loaded.error) {
    return (
      <section className="card chat-thread chat-placeholder">
        <span className="empty-icon">
          <Icon name="alert" size={26} />
        </span>
        <p>{loaded.error}</p>
        <Link to={backHref} className="btn btn-ghost btn-sm">
          Voltar às conversas
        </Link>
      </section>
    )
  }
  if (!t) {
    return (
      <section className="card chat-thread">
        <div className="loading-block">
          <span className="spinner" aria-label="Carregando" />
        </div>
      </section>
    )
  }

  const c = t.conversation
  const who = admin
    ? { name: c.store?.name ?? 'Loja', detail: c.openedBy ? `Aberta por ${c.openedBy.name} · ${c.openedBy.email}` : '' }
    : c.channel === 'support'
      ? { name: 'Opta', detail: c.openedBy ? `Aberta por ${c.openedBy.name}` : '' }
      : { name: c.customer?.name ?? 'Cliente', detail: c.customer?.email ?? '' }

  return (
    <section className="card chat-thread" aria-labelledby={`${inputId}-title`}>
      <header className="chat-head">
        <Link to={backHref} className="icon-btn chat-back" aria-label="Voltar às conversas">
          <Icon name="arrow" size={16} strokeWidth={2} />
        </Link>
        <div className="chat-head-main">
          <h2 id={`${inputId}-title`}>{c.subject}</h2>
          <p className="muted">
            {who.name}
            {who.detail && ` · ${who.detail}`}
          </p>
          <div className="chat-head-chips">
            <span className="chip chip-outline">{c.topicLabel}</span>
            {c.orderNumber && <span className="chip chip-outline">Pedido #{c.orderNumber}</span>}
            {c.status === 'closed' && <span className="chip chip-dashed">Encerrada</span>}
          </div>
        </div>
        <div className="chat-head-actions">
          {admin && c.store && (
            <Link to={`/admin/lojas/${c.store.id}`} className="btn btn-ghost btn-sm">
              Ver loja
            </Link>
          )}
          <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => void toggleStatus()}>
            {c.status === 'open' ? 'Encerrar' : 'Reabrir'}
          </button>
        </div>
      </header>

      <div className="chat-messages" aria-live="polite">
        {t.messages.map((m, i) => (
          <Bubble key={m.id} m={m} showDay={i === 0 || !sameDay(t.messages[i - 1]!.createdAt, m.createdAt)} />
        ))}
        <div ref={end} />
      </div>

      <form className="chat-compose" onSubmit={send}>
        {error && (
          <div className="form-alert" role="alert">
            <Icon name="alert" size={18} />
            {error}
          </div>
        )}
        {c.status === 'closed' && <p className="field-hint">A conversa está encerrada. Responder reabre a conversa.</p>}
        <label htmlFor={inputId} className="sr-only">
          Sua resposta
        </label>
        <div className="chat-compose-box">
          <textarea
            id={inputId}
            className="textarea"
            rows={2}
            maxLength={4000}
            placeholder={c.channel === 'customer' ? `Responder ${c.customer?.name.split(/\s+/)[0] ?? 'o cliente'}…` : admin ? `Responder ${c.store?.name ?? 'a loja'}…` : 'Escrever para a Opta…'}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKey}
          />
          <button type="submit" className="btn btn-primary" disabled={!text.trim() || !!busy}>
            <Icon name="send" size={16} strokeWidth={2} />
            {busy === 'send' ? 'Enviando…' : 'Enviar'}
          </button>
        </div>
        <p className="field-hint">
          Enter envia, Shift+Enter pula linha.{' '}
          {c.channel === 'customer'
            ? 'O cliente recebe um aviso por e-mail e vê a resposta na conta dele, no site.'
            : admin
              ? 'A loja recebe um aviso por e-mail.'
              : 'A Opta recebe um aviso por e-mail.'}
        </p>
      </form>
    </section>
  )
}

function Bubble({ m, showDay }: { m: ChatMessage; showDay: boolean }) {
  return (
    <>
      {showDay && (
        <p className="chat-day">
          <span>{dayLabel(m.createdAt)}</span>
        </p>
      )}
      <article className="chat-bubble" data-mine={m.mine || undefined} data-from={m.from}>
        <header>
          <strong>{m.mine ? 'Você' : m.authorName}</strong>
          {m.mine && <span className="muted">{m.authorName}</span>}
          <time dateTime={m.createdAt}>{timeOf(m.createdAt)}</time>
        </header>
        <p>{m.text}</p>
      </article>
    </>
  )
}

// ---------- Nova conversa com a Opta ----------

function NewSupportSheet({ onClose, onCreated }: { onClose: () => void; onCreated: (t: Thread) => void }) {
  const id = useId()
  const sheet = useSheet(onClose)
  const [topic, setTopic] = useState<ChatTopic>('duvida')
  const [subject, setSubject] = useState('')
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [fields, setFields] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    const missing: Record<string, string> = {}
    if (subject.trim().length < 3) missing.subject = 'Escreva o assunto.'
    if (!text.trim()) missing.text = 'Escreva a mensagem.'
    setFields(missing)
    if (Object.keys(missing).length) return
    setBusy(true)
    setError('')
    try {
      const t = await startSupport({ topic, subject: subject.trim(), text: text.trim() })
      void refreshChatUnread(false)
      sheet.close()
      onCreated(t)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível enviar agora. Tente de novo.')
      if (err instanceof ApiError && err.fields) setFields(err.fields)
      setBusy(false)
    }
  }

  return (
    <dialog ref={sheet.ref} className="sheet" aria-labelledby={`${id}-title`} {...sheet.props}>
      <form method="dialog" className="sheet-close">
        <button type="submit" className="icon-btn" aria-label="Fechar">
          ×
        </button>
      </form>
      <header className="sheet-head">
        <span className="kpi-label">Nova conversa</span>
        <h2 id={`${id}-title`}>Falar com a Opta</h2>
        <p className="muted">A equipe da Opta recebe na hora, por aqui e por e-mail. A resposta chega em Mensagens e no e-mail da loja.</p>
      </header>
      <form className="form-stack" onSubmit={onSubmit} noValidate>
        {error && (
          <div className="form-alert" role="alert">
            <Icon name="alert" size={18} />
            {error}
          </div>
        )}
        <div className="field">
          <span className="field-label">Sobre o quê?</span>
          <Segmented label="Tipo da mensagem" options={topicOptions} value={topic} onChange={setTopic} />
        </div>
        <div className="field" data-invalid={fields.subject ? '' : undefined}>
          <label htmlFor={`${id}-subject`}>Assunto</label>
          <div className="input">
            <input
              id={`${id}-subject`}
              maxLength={120}
              value={subject}
              placeholder="Ex.: Como ativar o Pix"
              onChange={(e) => setSubject(e.target.value)}
              aria-invalid={!!fields.subject}
            />
          </div>
          {fields.subject && <span className="field-error">{fields.subject}</span>}
        </div>
        <div className="field" data-invalid={fields.text ? '' : undefined}>
          <label htmlFor={`${id}-text`}>Mensagem</label>
          <textarea
            id={`${id}-text`}
            className="textarea"
            style={{ minHeight: 160 }}
            maxLength={4000}
            value={text}
            placeholder="Conte com detalhes: o que tentou fazer, o que apareceu na tela…"
            onChange={(e) => setText(e.target.value)}
            aria-invalid={!!fields.text}
          />
          {fields.text && <span className="field-error">{fields.text}</span>}
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => sheet.close()}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
            {busy ? 'Enviando…' : 'Enviar para a Opta'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
