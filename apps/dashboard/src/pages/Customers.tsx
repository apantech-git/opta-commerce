import { formatBRL } from '@opta/shared'
import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Icon } from '../components/Icon.tsx'
import { Pager } from '../components/Pager.tsx'
import { Segmented } from '../components/Segmented.tsx'
import { Stat } from '../components/Stat.tsx'
import { initials } from '../lib/auth.ts'
import type { Page } from '../lib/catalog.ts'
import { stagger } from '../lib/motion.ts'
import {
  customerSummary,
  type CustomerAccountFilter,
  type CustomerRow,
  type CustomerSort,
  formatPhone,
  listCustomers,
  loginLabel,
  whatsappUrl,
  whenLabel,
} from '../lib/orders.ts'
import { useLoad } from '../lib/useLoad.ts'

const intFmt = new Intl.NumberFormat('pt-BR')

const sorts: { value: CustomerSort; label: string }[] = [
  { value: 'recent', label: 'Recentes' },
  { value: 'spent', label: 'Mais gastaram' },
  { value: 'orders', label: 'Mais compras' },
  { value: 'name', label: 'A–Z' },
  { value: 'signup', label: 'Novas contas' },
]

const accountFilters: { value: CustomerAccountFilter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'yes', label: 'Com conta' },
  { value: 'no', label: 'Sem conta' },
]

/** Clientes como agenda: indicadores no topo e um cartão de contato por pessoa. */
export function Customers() {
  const [params, setParams] = useSearchParams()
  const search = params.get('busca') ?? ''
  const raw = params.get('ordem') as CustomerSort | null
  const sort = sorts.some((s) => s.value === raw) ? raw! : 'recent'
  const rawAccount = params.get('conta') as CustomerAccountFilter | null
  const account = accountFilters.some((f) => f.value === rawAccount) ? rawAccount! : 'all'
  const page = Math.max(1, Number(params.get('pagina')) || 1)
  const [typed, setTyped] = useState(search)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [now] = useState(() => new Date())

  const summary = useLoad('summary', customerSummary, '')
  const { data, error } = useLoad<Page<CustomerRow>>(
    JSON.stringify([page, search, sort, account]),
    () => listCustomers({ page, search: search || undefined, sort, account, limit: 24 }),
    'Não foi possível carregar os clientes.',
  )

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

  const s = summary.data
  const pct = s && s.total ? Math.round((s.returning / s.total) * 100) : 0
  // A barra do cartão compara o gasto com o de quem mais gastou na página.
  const top = data?.items.reduce((max, c) => Math.max(max, c.totalSpentCents), 0) ?? 0

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <h1>Clientes</h1>
          <p>Quem comprou ou criou conta na loja, com o histórico e o contato.</p>
        </div>
      </div>

      <div className="grid grid-kpi stat-row">
        <Stat i={1} icon="users" label="Clientes" value={s?.total ?? null} note={s ? `${intFmt.format(s.accounts)} com conta, ${intFmt.format(s.newLast30)} novos em 30 dias` : undefined} />
        <Stat i={2} icon="history" label="Voltaram a comprar" value={s?.returning ?? null} note={s ? `${pct}% dos clientes` : undefined} />
        <Stat i={3} icon="ticket" label="Ticket médio" value={s?.averageTicketCents ?? null} format={(v) => formatBRL(Math.round(v))} note="por compra paga" />
        <Stat i={4} icon="money" label="Total comprado" value={s?.totalSpentCents ?? null} format={(v) => formatBRL(Math.round(v))} note="soma das compras pagas" />
      </div>

      <div className="list-tools toolbar reveal" style={stagger(5)}>
        <label className="search">
          <Icon name="search" size={17} strokeWidth={2} />
          <span className="sr-only">Buscar clientes</span>
          <input type="search" placeholder="Nome, e-mail ou telefone" value={typed} onChange={(e) => onType(e.target.value)} />
        </label>
        <Segmented scroll label="Filtrar por conta na loja" options={accountFilters} value={account} onChange={(v) => update({ conta: v === 'all' ? '' : v, pagina: '' })} />
        <Segmented scroll label="Ordenar clientes" options={sorts} value={sort} onChange={(v) => update({ ordem: v === 'recent' ? '' : v, pagina: '' })} />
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
      ) : data.items.length === 0 ? (
        <section className="card empty reveal">
          <span className="empty-icon">
            <Icon name="users" size={26} />
          </span>
          <h2>{search || account !== 'all' ? 'Nada encontrado' : 'Nenhum cliente ainda'}</h2>
          <p>
            {search
              ? 'Busque pelo nome, e-mail ou telefone.'
              : account !== 'all'
                ? 'Nenhum cliente neste filtro.'
                : 'Quem criar conta ou comprar na loja aparece aqui, com o histórico de pedidos.'}
          </p>
        </section>
      ) : (
        <>
          <ul className="people">
            {data.items.map((c, i) => (
              <li key={c.id} className="card person-card reveal" style={stagger(i + 6)} data-returning={c.ordersCount >= 2 || undefined}>
                <Link viewTransition to={`/clientes/${c.id}`} className="person-card-link" aria-label={`Ficha de ${c.name}`} />
                <div className="person-card-top">
                  <span className="avatar avatar-lg">{initials(c.name)}</span>
                  <div>
                    <strong>{c.name}</strong>
                    <small>{c.city || 'Sem endereço'}</small>
                  </div>
                  <span className="person-card-chips">
                    {c.account && (
                      <span className="chip chip-soft" title={`Entra com ${c.account.providers.map((p) => loginLabel[p]).join(', ')}`}>
                        conta
                      </span>
                    )}
                    {c.ordersCount >= 2 && <span className="chip chip-soft">recorrente</span>}
                  </span>
                </div>
                <dl className="person-card-stats">
                  <div>
                    <dt>Compras</dt>
                    <dd className="num">{c.ordersCount}</dd>
                  </div>
                  <div>
                    <dt>Total</dt>
                    <dd className="num">{formatBRL(c.totalSpentCents)}</dd>
                  </div>
                  <div>
                    <dt>Último pedido</dt>
                    <dd>{c.lastOrderAt ? whenLabel(c.lastOrderAt, now) : c.account ? 'nenhum ainda' : '—'}</dd>
                  </div>
                </dl>
                <div className="meter" aria-hidden="true">
                  <i style={stagger(i, { '--w': `${top ? Math.max(3, Math.round((c.totalSpentCents / top) * 100)) : 0}%` })} />
                </div>
                <div className="person-card-actions">
                  {c.phone && (
                    <a className="btn btn-ghost btn-sm" href={whatsappUrl(c.phone)} target="_blank" rel="noreferrer" title={formatPhone(c.phone)}>
                      <Icon name="phone" size={14} /> WhatsApp
                    </a>
                  )}
                  <a className="btn btn-ghost btn-sm" href={`mailto:${c.email}`} title={c.email}>
                    <Icon name="mail" size={14} /> E-mail
                  </a>
                </div>
              </li>
            ))}
          </ul>
          <Pager page={page} total={data.total} limit={data.limit} update={update} />
        </>
      )}
    </>
  )
}
