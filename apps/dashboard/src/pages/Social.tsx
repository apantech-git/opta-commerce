import { type FormEvent, type ReactNode, useEffect, useId, useState } from 'react'
import { useSearchParams } from 'react-router'
import { BarChart } from '../components/BarChart.tsx'
import { Icon } from '../components/Icon.tsx'
import { Segmented } from '../components/Segmented.tsx'
import { Stat } from '../components/Stat.tsx'
import { ApiError } from '../lib/api.ts'
import { useSession } from '../lib/auth.ts'
import { stagger } from '../lib/motion.ts'
import {
  connectError,
  connectInstagram,
  delta,
  deleteComment,
  disconnectInstagram,
  getOverview,
  getSocial,
  hideComment,
  type IgComment,
  type IgPost,
  type IgReply,
  listComments,
  listPosts,
  replyComment,
  type SocialAccount,
  type SocialOverview,
  type SocialStatus,
} from '../lib/social.ts'
import { toast } from '../lib/toast.ts'
import { useLoad } from '../lib/useLoad.ts'
import { useSheet } from '../lib/useSheet.ts'

const intFmt = new Intl.NumberFormat('pt-BR')
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })
const int = (v: number) => intFmt.format(Math.round(v))
const dayShort = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', timeZone: 'UTC' })
const dayLong = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const postDate = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Sao_Paulo' })
const when = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
const utcDay = (d: string) => new Date(`${d}T12:00:00Z`)

/** Seguidores, alcance, posts e comentários do Instagram da loja. */
export function Social() {
  const [params, setParams] = useSearchParams()
  const [version, setVersion] = useState(0)
  const { data, error, set } = useLoad(`social:${version}`, getSocial, 'Não foi possível carregar as redes sociais.')

  // Volta do Instagram: avisa o resultado e limpa o endereço.
  useEffect(() => {
    const ok = params.get('conectado')
    const err = params.get('erro')
    if (!ok && !err) return
    if (ok) toast('Instagram conectado. Os números aparecem abaixo.')
    else toast.error(connectError[err!] ?? connectError.falhou!)
    setParams({}, { replace: true })
  }, [params, setParams])

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <h1>Redes sociais</h1>
          <p>Acompanhe o Instagram da loja e responda os comentários sem sair do painel.</p>
        </div>
      </div>
      {error ? (
        <div className="form-alert" role="alert">
          <Icon name="alert" size={18} />
          {error}
        </div>
      ) : !data ? (
        <div className="loading-block">
          <span className="spinner" aria-label="Carregando" />
        </div>
      ) : data.account ? (
        <Connected
          status={data}
          account={data.account}
          onExpired={() => set({ ...data, account: { ...data.account!, status: 'expired' } })}
          onDisconnected={() => setVersion((v) => v + 1)}
        />
      ) : (
        <Connect status={data} />
      )}
    </>
  )
}

/** Abre a autorização do Instagram na mesma aba (ele volta para esta tela). */
function useConnect() {
  const [busy, setBusy] = useState(false)
  async function start() {
    setBusy(true)
    try {
      const { url } = await connectInstagram()
      window.location.assign(url)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Não foi possível abrir o Instagram agora.')
      setBusy(false)
    }
  }
  return { busy, start }
}

function Connect({ status }: { status: SocialStatus }) {
  const session = useSession()
  const owner = session?.role === 'owner'
  const { busy, start } = useConnect()
  return (
    <section className="card social-connect reveal" style={stagger(1)}>
      <span className="social-mark" aria-hidden="true">
        <Icon name="instagram" size={30} />
      </span>
      <div className="social-connect-body">
        <h2>Conecte o Instagram da loja</h2>
        <p className="muted">Você entra com a conta do Instagram e autoriza a Opta a ler os números e cuidar dos comentários. Dá para desconectar quando quiser.</p>
        <ul className="facts">
          <li>
            <Icon name="users" size={16} />
            <span>Seguidores, alcance, visualizações e visitas ao perfil, por semana ou por mês.</span>
          </li>
          <li>
            <Icon name="layers" size={16} />
            <span>Desempenho de cada post e reel: alcance, curtidas, salvamentos e compartilhamentos.</span>
          </li>
          <li>
            <Icon name="chat" size={16} />
            <span>Comentários dos posts para responder, ocultar ou apagar.</span>
          </li>
          <li>
            <Icon name="info" size={16} />
            <span>A conta precisa ser profissional (comercial ou de criador). Uma conta pessoal muda em Configurações do Instagram, em "Tipo de conta e ferramentas".</span>
          </li>
        </ul>
        {!status.available ? (
          <div className="notice">
            <Icon name="info" size={18} />A conexão com o Instagram ainda está sendo liberada pela Meta. Assim que estiver pronta, o botão aparece aqui.
          </div>
        ) : owner ? (
          <div className="social-connect-actions">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void start()}>
              <Icon name="instagram" size={18} />
              {busy ? 'Abrindo o Instagram…' : 'Conectar Instagram'}
            </button>
            {status.demo && <span className="card-note">Ambiente de testes: conecta uma conta de demonstração.</span>}
          </div>
        ) : (
          <p className="card-note">Só o dono da loja pode conectar o Instagram.</p>
        )}
      </div>
    </section>
  )
}

function Connected({
  status,
  account,
  onExpired,
  onDisconnected,
}: {
  status: SocialStatus
  account: SocialAccount
  onExpired: () => void
  onDisconnected: () => void
}) {
  const session = useSession()
  const owner = session?.role === 'owner'
  const { busy, start } = useConnect()
  const [days, setDays] = useState<'7' | '30'>('30')
  const [post, setPost] = useState<IgPost | null>(null)
  const expired = account.status === 'expired'

  async function onDisconnect() {
    if (!confirm(`Desconectar @${account.username}? O histórico de seguidores guardado na Opta será apagado.`)) return
    try {
      await disconnectInstagram()
      toast('Instagram desconectado.')
      onDisconnected()
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Não foi possível desconectar agora.')
    }
  }

  return (
    <>
      <section className="card social-profile reveal" style={stagger(1)}>
        <Avatar account={account} />
        <div className="social-profile-id">
          <h2>{account.name || `@${account.username}`}</h2>
          <a className="link" href={`https://www.instagram.com/${account.username}/`} target="_blank" rel="noreferrer">
            @{account.username}
          </a>
        </div>
        <dl className="social-profile-counts num">
          <div>
            <dt>Seguidores</dt>
            <dd>{int(account.followersCount)}</dd>
          </div>
          <div>
            <dt>Seguindo</dt>
            <dd>{int(account.followsCount)}</dd>
          </div>
          <div>
            <dt>Posts</dt>
            <dd>{int(account.mediaCount)}</dd>
          </div>
        </dl>
        {owner && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void onDisconnect()}>
            Desconectar
          </button>
        )}
      </section>

      {status.demo && (
        <div className="notice reveal" style={stagger(2)}>
          <Icon name="info" size={18} />
          Conta de demonstração: os números são de exemplo, para testar a tela sem um app da Meta.
        </div>
      )}

      {expired ? (
        <div className="notice reveal" style={stagger(2)}>
          <Icon name="alert" size={18} />
          <span>
            O acesso ao Instagram venceu ou foi removido, e os números pararam de atualizar.{' '}
            {owner ? (
              <button type="button" className="link" disabled={busy} onClick={() => void start()}>
                Conectar de novo
              </button>
            ) : (
              'Peça para o dono da loja conectar de novo.'
            )}
          </span>
        </div>
      ) : (
        <>
          <div className="social-period reveal" style={stagger(2)}>
            <Segmented
              label="Período"
              value={days}
              onChange={setDays}
              options={[
                { value: '7', label: '7 dias' },
                { value: '30', label: '30 dias' },
              ]}
            />
          </div>
          <Overview days={Number(days) as 7 | 30} onExpired={onExpired}>
            <Posts onOpen={setPost} onExpired={onExpired} />
          </Overview>
        </>
      )}
      {post && <PostSheet post={post} account={account} onClose={() => setPost(null)} />}
    </>
  )
}

function Avatar({ account }: { account: SocialAccount }) {
  const [broken, setBroken] = useState(false)
  return account.pictureUrl && !broken ? (
    <img className="social-avatar" src={account.pictureUrl} alt="" onError={() => setBroken(true)} />
  ) : (
    <span className="social-avatar" aria-hidden="true">
      {account.username.slice(0, 1).toUpperCase()}
    </span>
  )
}

/** "+12% vs. 30 dias antes", ou um texto alternativo quando não dá para comparar. */
function vsNote(now: number | null, before: number | null, days: number, fallback?: string) {
  if (now == null) return 'A Meta ainda não mandou este número'
  const d = delta(now, before)
  if (d == null) return fallback
  return `${d > 0 ? '+' : ''}${d}% em relação aos ${days} dias anteriores`
}

/** Números do período; os posts (`children`) entram entre os números e o gráfico de alcance. */
function Overview({ days, onExpired, children }: { days: 7 | 30; onExpired: () => void; children: ReactNode }) {
  const { data, error } = useLoad(
    `overview:${days}`,
    () =>
      getOverview(days).catch((err) => {
        if (err instanceof ApiError && err.code === 'INSTAGRAM_EXPIRED') onExpired()
        throw err
      }),
    'Não foi possível carregar os números do Instagram.',
  )
  if (error) {
    return (
      <>
        <div className="form-alert" role="alert">
          <Icon name="alert" size={18} />
          {error}
        </div>
        {children}
      </>
    )
  }
  const t = data?.totals
  const p = data?.previous
  const f = data?.followers
  const follow =
    f?.change != null
      ? `${f.change > 0 ? '+' : ''}${int(f.change)} no período`
      : t?.follows != null
        ? `${int(t.follows)} novos no período`
        : 'O histórico começa no dia da conexão'
  return (
    <>
      <div className="grid grid-kpi social-kpis">
        <Stat i={0} icon="users" label="Seguidores" value={f?.count ?? null} format={int} note={data ? follow : undefined} />
        <Stat i={1} icon="eye" label="Contas alcançadas" value={t ? (t.reach ?? 0) : null} format={int} note={data ? vsNote(t!.reach, p!.reach, days) : undefined} />
        <Stat i={2} icon="layers" label="Visualizações" value={t ? (t.views ?? 0) : null} format={int} note={data ? vsNote(t!.views, p!.views, days) : undefined} />
        <Stat
          i={3}
          icon="chat"
          label="Interações"
          value={t ? (t.totalInteractions ?? 0) : null}
          format={int}
          note={data ? vsNote(t!.totalInteractions, p!.totalInteractions, days, 'Curtidas, comentários, salvamentos e compartilhamentos') : undefined}
        />
        <Stat i={4} icon="store" label="Visitas ao perfil" value={t ? (t.profileViews ?? 0) : null} format={int} note={data ? vsNote(t!.profileViews, p!.profileViews, days) : undefined} />
        <Stat
          i={5}
          icon="arrow"
          label="Cliques no link da bio"
          value={t ? (t.linkTaps ?? 0) : null}
          format={int}
          note={data ? vsNote(t!.linkTaps, p!.linkTaps, days, 'Inclui o link da loja, se estiver na bio') : undefined}
        />
      </div>
      {children}
      <ReachChart data={data} />
    </>
  )
}

function ReachChart({ data }: { data: SocialOverview | null }) {
  const series = data?.reachByDay ?? []
  const n = series.length
  const idx = n <= 7 ? series.map((_, i) => i) : [0, Math.round((n - 1) / 4), Math.round((n - 1) / 2), Math.round(((n - 1) * 3) / 4), n - 1]
  return (
    <section className="card reveal" style={stagger(5)}>
      <div className="card-head">
        <div>
          <h2>Alcance por dia</h2>
          <p>{data ? `Contas diferentes que viram a loja, de ${dayShort.format(utcDay(data.since))} a ${dayShort.format(utcDay(data.until))}` : 'Carregando…'}</p>
        </div>
      </div>
      {!data ? (
        <div className="loading-block">
          <span className="spinner" aria-label="Carregando" />
        </div>
      ) : n === 0 ? (
        <p className="muted">A Meta ainda não tem o alcance diário deste período. Os números chegam com até dois dias de atraso.</p>
      ) : (
        <BarChart
          label="Contas alcançadas por dia"
          points={series.map((d) => ({ key: d.date, value: d.value, tip: int(d.value), sub: dayLong.format(utcDay(d.date)) }))}
          xLabels={idx.map((i) => dayShort.format(utcDay(series[i]!.date)))}
          yFormat={(v) => compact.format(v)}
        />
      )}
      <span className="card-note">Os números do Instagram podem levar até 48 horas para fechar.</span>
    </section>
  )
}

function Posts({ onOpen, onExpired }: { onOpen: (p: IgPost) => void; onExpired: () => void }) {
  const [items, setItems] = useState<IgPost[] | null>(null)
  const [next, setNext] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function load(after?: string) {
    setLoading(true)
    try {
      const page = await listPosts(after)
      setItems((prev) => [...(after ? (prev ?? []) : []), ...page.items])
      setNext(page.next)
      setError('')
    } catch (err) {
      if (err instanceof ApiError && err.code === 'INSTAGRAM_EXPIRED') onExpired()
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar os posts.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let alive = true
    listPosts()
      .then((page) => {
        if (!alive) return
        setItems(page.items)
        setNext(page.next)
      })
      .catch((err) => alive && setError(err instanceof ApiError ? err.message : 'Não foi possível carregar os posts.'))
    return () => {
      alive = false
    }
  }, [])

  return (
    <section className="card reveal" style={stagger(4)}>
      <div className="card-head">
        <div>
          <h2>Posts recentes</h2>
          <p>Toque em um post para ver o desempenho e os comentários</p>
        </div>
      </div>
      {error && (
        <div className="form-alert" role="alert">
          <Icon name="alert" size={18} />
          {error}
        </div>
      )}
      {!items ? (
        !error && (
          <div className="loading-block">
            <span className="spinner" aria-label="Carregando" />
          </div>
        )
      ) : items.length === 0 ? (
        <p className="muted">A conta ainda não tem posts.</p>
      ) : (
        <ul className="social-posts">
          {items.map((p, i) => (
            <li key={p.id} style={stagger(Math.min(i, 12))}>
              <button type="button" className="social-post" onClick={() => onOpen(p)} aria-label={`Abrir post de ${postDate.format(new Date(p.timestamp))}`}>
                <PostImage post={p} />
                <span className="social-post-stats num">
                  <span title="Contas alcançadas">
                    <Icon name="eye" size={14} />
                    {p.insights?.reach != null ? compact.format(p.insights.reach) : '—'}
                  </span>
                  <span title="Curtidas">
                    <Icon name="heart" size={14} />
                    {p.likes != null ? compact.format(p.likes) : '—'}
                  </span>
                  <span title="Comentários">
                    <Icon name="chat" size={14} />
                    {compact.format(p.comments)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {next && (
        <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: 'center' }} disabled={loading} onClick={() => void load(next)}>
          {loading ? 'Carregando…' : 'Ver posts mais antigos'}
        </button>
      )}
    </section>
  )
}

function PostImage({ post }: { post: IgPost }) {
  const [broken, setBroken] = useState(false)
  const kind = post.reel ? 'Reel' : post.kind === 'CAROUSEL_ALBUM' ? 'Carrossel' : post.kind === 'VIDEO' ? 'Vídeo' : null
  return (
    <span className="social-post-media">
      {kind && <span className="chip chip-solid social-post-kind">{kind}</span>}
      {post.image && !broken ? (
        <img src={post.image} alt="" loading="lazy" onError={() => setBroken(true)} />
      ) : (
        <span className="social-post-text">{post.caption || 'Post sem legenda'}</span>
      )}
    </span>
  )
}

function PostSheet({ post, account, onClose }: { post: IgPost; account: SocialAccount; onClose: () => void }) {
  const id = useId()
  const sheet = useSheet(onClose)
  const ins = post.insights
  const metric = (v: number | null | undefined) => (v == null ? '—' : int(v))
  return (
    <dialog ref={sheet.ref} className="sheet social-sheet" aria-labelledby={`${id}-title`} {...sheet.props}>
      <form method="dialog" className="sheet-close">
        <button type="submit" className="icon-btn" aria-label="Fechar">
          ×
        </button>
      </form>
      <header className="sheet-head">
        <span className="kpi-label">{post.reel ? 'Reel' : 'Post'}</span>
        <h2 id={`${id}-title`}>{postDate.format(new Date(post.timestamp))}</h2>
        <a className="link" href={post.permalink} target="_blank" rel="noreferrer">
          Abrir no Instagram
        </a>
      </header>
      <div className="social-sheet-post">
        <PostImage post={post} />
        {post.caption && <p className="social-caption">{post.caption}</p>}
      </div>
      <dl className="social-metrics num">
        <div>
          <dt>Alcance</dt>
          <dd>{metric(ins?.reach)}</dd>
        </div>
        <div>
          <dt>Visualizações</dt>
          <dd>{metric(ins?.views)}</dd>
        </div>
        <div>
          <dt>Curtidas</dt>
          <dd>{metric(post.likes)}</dd>
        </div>
        <div>
          <dt>Comentários</dt>
          <dd>{metric(post.comments)}</dd>
        </div>
        <div>
          <dt>Salvamentos</dt>
          <dd>{metric(ins?.saves)}</dd>
        </div>
        <div>
          <dt>Compartilhamentos</dt>
          <dd>{metric(ins?.shares)}</dd>
        </div>
      </dl>
      <Comments mediaId={post.id} canModerate={account.canModerate} me={account.username} />
    </dialog>
  )
}

function Comments({ mediaId, canModerate, me }: { mediaId: string; canModerate: boolean; me: string }) {
  const { data, error, set } = useLoad(`comments:${mediaId}`, () => listComments(mediaId).then((r) => r.items), 'Não foi possível carregar os comentários.')
  const [replyTo, setReplyTo] = useState<string | null>(null)

  const update = (fn: (list: IgComment[]) => IgComment[]) => data && set(fn(data))

  async function onHide(c: IgReply) {
    try {
      await hideComment(c.id, !c.hidden)
      update((list) =>
        list.map((x) =>
          x.id === c.id ? { ...x, hidden: !c.hidden } : { ...x, replies: x.replies.map((r) => (r.id === c.id ? { ...r, hidden: !c.hidden } : r)) },
        ),
      )
      toast(c.hidden ? 'Comentário visível de novo.' : 'Comentário ocultado. Só quem escreveu ainda vê.')
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Não foi possível alterar o comentário.')
    }
  }

  async function onDelete(c: IgReply) {
    if (!confirm(`Apagar o comentário de @${c.username}? Não dá para desfazer.`)) return
    try {
      await deleteComment(c.id)
      update((list) => list.filter((x) => x.id !== c.id).map((x) => ({ ...x, replies: x.replies.filter((r) => r.id !== c.id) })))
      toast('Comentário apagado.')
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Não foi possível apagar o comentário.')
    }
  }

  function onReplied(parent: string, reply: IgReply) {
    update((list) => list.map((x) => (x.id === parent ? { ...x, replies: [...x.replies, reply] } : x)))
    setReplyTo(null)
  }

  return (
    <section className="social-comments" aria-label="Comentários">
      <h3>Comentários</h3>
      {error ? (
        <div className="form-alert" role="alert">
          <Icon name="alert" size={18} />
          {error}
        </div>
      ) : !data ? (
        <div className="loading-block">
          <span className="spinner" aria-label="Carregando" />
        </div>
      ) : data.length === 0 ? (
        <p className="muted">Nenhum comentário neste post.</p>
      ) : (
        <ul className="social-thread">
          {data.map((c) => (
            <li key={c.id}>
              <CommentRow c={c} canModerate={canModerate} onReply={() => setReplyTo(replyTo === c.id ? null : c.id)} onHide={onHide} onDelete={onDelete} />
              {c.replies.length > 0 && (
                <ul className="social-replies">
                  {c.replies.map((r) => (
                    <li key={r.id}>
                      <CommentRow c={r} canModerate={canModerate} onHide={onHide} onDelete={onDelete} />
                    </li>
                  ))}
                </ul>
              )}
              {replyTo === c.id && <ReplyForm comment={c} me={me} onDone={(r) => onReplied(c.id, r)} onCancel={() => setReplyTo(null)} />}
            </li>
          ))}
        </ul>
      )}
      {!canModerate && data && data.length > 0 && <p className="card-note">Para responder e moderar, conecte o Instagram de novo autorizando os comentários.</p>}
    </section>
  )
}

function CommentRow({
  c,
  canModerate,
  onReply,
  onHide,
  onDelete,
}: {
  c: IgReply
  canModerate: boolean
  onReply?: () => void
  onHide: (c: IgReply) => void
  onDelete: (c: IgReply) => void
}) {
  return (
    <div className="social-comment" data-hidden={c.hidden || undefined}>
      <p>
        <b>@{c.username}</b> {c.text}
      </p>
      <div className="social-comment-meta">
        <span className="muted num">{when.format(new Date(c.timestamp))}</span>
        {c.hidden && <span className="chip chip-outline">Oculto</span>}
        {canModerate && (
          <span className="social-comment-actions">
            {onReply && (
              <button type="button" className="link" onClick={onReply}>
                Responder
              </button>
            )}
            <button type="button" className="link" onClick={() => onHide(c)}>
              {c.hidden ? 'Mostrar' : 'Ocultar'}
            </button>
            <button type="button" className="link" onClick={() => onDelete(c)}>
              Apagar
            </button>
          </span>
        )}
      </div>
    </div>
  )
}

function ReplyForm({ comment, me, onDone, onCancel }: { comment: IgComment; me: string; onDone: (r: IgReply) => void; onCancel: () => void }) {
  const id = useId()
  const [text, setText] = useState(`@${comment.username} `)
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    const message = text.trim()
    if (!message) return
    setBusy(true)
    try {
      const res = await replyComment(comment.id, message)
      onDone({ id: res.id, text: message, username: me, timestamp: new Date().toISOString(), likes: 0, hidden: false })
      toast('Resposta publicada no Instagram.')
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Não foi possível publicar a resposta.')
      setBusy(false)
    }
  }

  return (
    <form className="social-reply" onSubmit={onSubmit}>
      <label htmlFor={`${id}-reply`} className="sr-only">
        Resposta para @{comment.username}
      </label>
      <textarea id={`${id}-reply`} className="textarea" rows={2} maxLength={2200} value={text} autoFocus onChange={(e) => setText(e.target.value)} />
      <div className="social-reply-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !text.trim()}>
          {busy ? 'Publicando…' : 'Publicar resposta'}
        </button>
      </div>
    </form>
  )
}
