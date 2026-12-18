import { formatBRL, storeHost } from '@opta/shared'
import { useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Icon } from '../../components/Icon.tsx'
import { Pager } from '../../components/Pager.tsx'
import { Segmented } from '../../components/Segmented.tsx'
import { listStores, paymentsChip, paymentsLabel, type StoreFilter, type StoreRow, type StoreSort } from '../../lib/admin.ts'
import type { Page } from '../../lib/catalog.ts'
import { stagger } from '../../lib/motion.ts'
import { useLoad } from '../../lib/useLoad.ts'

const filters: { value: StoreFilter; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'attention', label: 'Pedem atenção' },
  { value: 'setup', label: 'Configurando' },
  { value: 'selling', label: 'Vendendo' },
  { value: 'suspended', label: 'Suspensas' },
]

const sorts: { value: StoreSort; label: string }[] = [
  { value: 'recent', label: 'Recentes' },
  { value: 'gmv', label: 'Mais vendem' },
  { value: 'orders', label: 'Mais pedidos' },
  { value: 'setup', label: 'Configuração' },
  { value: 'name', label: 'A–Z' },
]

const shortDate = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })

/** Lojas parceiras: busca, filtros e os números de cada uma numa linha. */
export function AdminStores() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const search = params.get('busca') ?? ''
  const rawFilter = params.get('status') as StoreFilter | null
  const status = filters.some((f) => f.value === rawFilter) ? rawFilter! : 'all'
  const rawSort = params.get('ordem') as StoreSort | null
  const sort = sorts.some((s) => s.value === rawSort) ? rawSort! : 'recent'
  const page = Math.max(1, Number(params.get('pagina')) || 1)
  const [typed, setTyped] = useState(search)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  // A busca do topo leva para cá com ?busca=: o campo acompanha.
  const [lastSearch, setLastSearch] = useState(search)
  if (lastSearch !== search) {
    setLastSearch(search)
    setTyped(search)
  }

  const { data, error } = useLoad<Page<StoreRow>>(
    JSON.stringify([page, search, status, sort]),
    () => listStores({ page, search: search || undefined, status, sort, limit: 20 }),
    'Não foi possível carregar as lojas.',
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

  const filtered = !!search || status !== 'all'

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <h1>Lojas parceiras</h1>
          <p>
            {data
              ? `${data.total === 1 ? '1 loja' : `${data.total} lojas`}${filtered ? ' neste filtro' : ' na Opta'}`
              : 'Todas as lojas da Opta, com vendas, configuração e pagamentos.'}
          </p>
        </div>
      </div>

      <section className="card reveal" style={stagger(1)}>
        <div className="list-tools">
          <label className="search">
            <Icon name="search" size={17} strokeWidth={2} />
            <span className="sr-only">Buscar lojas</span>
            <input type="search" placeholder="Loja, endereço, dona, e-mail ou CNPJ" value={typed} onChange={(e) => onType(e.target.value)} />
          </label>
          <Segmented scroll label="Filtrar lojas" options={filters} value={status} onChange={(v) => update({ status: v === 'all' ? '' : v, pagina: '' })} />
          <Segmented scroll label="Ordenar lojas" options={sorts} value={sort} onChange={(v) => update({ ordem: v === 'recent' ? '' : v, pagina: '' })} />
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
          <div className="empty">
            <span className="empty-icon">
              <Icon name="store" size={26} />
            </span>
            <h2>{filtered ? 'Nenhuma loja aqui' : 'Nenhuma loja ainda'}</h2>
            <p>
              {search
                ? 'Busque pelo nome da loja, o endereço, a dona, o e-mail ou o CNPJ.'
                : filtered
                  ? 'Nenhuma loja neste filtro.'
                  : 'As lojas cadastradas na Opta aparecem aqui.'}
            </p>
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table admin-stores">
                <thead>
                  <tr>
                    <th>Loja</th>
                    <th>Dona</th>
                    <th>Configuração</th>
                    <th>Pagamentos</th>
                    <th className="right">Vendas (30 dias)</th>
                    <th className="right">Comissão (30 dias)</th>
                    <th>Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((r, i) => (
                    <tr key={r.id} className="clickable" style={stagger(i)} onClick={() => navigate(`/admin/lojas/${r.id}`, { viewTransition: true })}>
                      <td className="admin-store-cell">
                        <span className="cell-person">
                          <Link viewTransition to={`/admin/lojas/${r.id}`} onClick={(e) => e.stopPropagation()}>
                            <strong>{r.name}</strong>
                          </Link>
                          <small>
                            {storeHost(r.slug)} · desde {shortDate.format(new Date(r.createdAt))}
                          </small>
                        </span>
                      </td>
                      <td data-label="Dona">
                        <span className="cell-person clip">
                          <span>{r.owner?.name ?? '—'}</span>
                          <small>{r.owner?.email}</small>
                        </span>
                      </td>
                      <td data-label="Configuração">
                        <span className="admin-setup" title={`${r.setup.done} de ${r.setup.total} passos feitos`}>
                          <span className="notif-steps" aria-hidden="true">
                            {Array.from({ length: r.setup.total }, (_, k) => (
                              <i key={k} data-done={k < r.setup.done || undefined} />
                            ))}
                          </span>
                          <span className="num">
                            {r.setup.done}/{r.setup.total}
                          </span>
                        </span>
                      </td>
                      <td data-label="Pagamentos">
                        <span className={paymentsChip[r.payments]}>{paymentsLabel[r.payments]}</span>
                      </td>
                      <td className="right" data-label="Vendas (30 dias)">
                        <span className="cell-person admin-cell-end">
                          <span className="num" style={{ fontWeight: 650 }}>
                            {formatBRL(r.gmv30Cents)}
                          </span>
                          <small className="num">
                            {r.orders30} {r.orders30 === 1 ? 'pedido' : 'pedidos'}
                          </small>
                        </span>
                      </td>
                      <td className="right num" data-label="Comissão (30 dias)">
                        {formatBRL(r.fee30Cents)}
                      </td>
                      <td data-label="Situação">
                        <span className="admin-status">
                          {r.status === 'suspended' ? (
                            <span className="chip chip-outline chip-alert">Suspensa</span>
                          ) : (
                            <span className="chip chip-soft">No ar</span>
                          )}
                          {r.attention.length > 0 && r.status !== 'suspended' && (
                            <span className="admin-flag" title={r.attention.map((a) => a.title).join(', ')}>
                              <Icon name="alert" size={14} />
                              {r.attention[0]!.title}
                            </span>
                          )}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={page} total={data.total} limit={data.limit} update={update} />
          </>
        )}
      </section>
    </>
  )
}
