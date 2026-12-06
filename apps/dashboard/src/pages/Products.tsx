import { formatBRL } from '@opta/shared'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Icon } from '../components/Icon.tsx'
import { ApiError } from '../lib/api.ts'
import { listProducts, type Page, type ProductRow, type ProductStatus, statusLabel } from '../lib/catalog.ts'
import { stagger } from '../lib/motion.ts'

const filters: { value: ProductStatus | ''; label: string }[] = [
  { value: '', label: 'Todos' },
  { value: 'active', label: 'À venda' },
  { value: 'draft', label: 'Rascunhos' },
  { value: 'archived', label: 'Arquivados' },
]

const statusChip: Record<ProductStatus, string> = {
  active: 'chip chip-solid',
  draft: 'chip chip-outline',
  archived: 'chip chip-dashed',
}

const price = (r: ProductRow['priceRange']) =>
  r.minCents === r.maxCents ? formatBRL(r.minCents) : `${formatBRL(r.minCents)} a ${formatBRL(r.maxCents)}`

export function Products() {
  const navigate = useNavigate()
  // Busca, filtro e página ficam na URL: voltar da edição mantém a lista como estava.
  const [params, setParams] = useSearchParams()
  const search = params.get('busca') ?? ''
  const status = (params.get('status') ?? '') as ProductStatus | ''
  const page = Math.max(1, Number(params.get('pagina')) || 1)

  const [typed, setTyped] = useState(search)
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // O resultado guarda a consulta que o gerou: trocar de filtro já mostra "carregando".
  const query = JSON.stringify([page, search, status])
  const [result, setResult] = useState<{ query: string; data?: Page<ProductRow>; error?: string } | null>(null)
  const current = result?.query === query ? result : null
  const data = current?.data ?? null
  const error = current?.error ?? ''

  function update(next: Record<string, string>) {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      if (v) p.set(k, v)
      else p.delete(k)
    }
    setParams(p, { replace: true })
  }

  // Busca enquanto digita, com uma pequena espera.
  function onType(value: string) {
    setTyped(value)
    clearTimeout(typingTimer.current)
    typingTimer.current = setTimeout(() => update({ busca: value.trim(), pagina: '' }), 300)
  }

  useEffect(() => {
    let alive = true
    listProducts({ page, search: search || undefined, status: status || undefined })
      .then((res) => alive && setResult({ query, data: res }))
      .catch(
        (err) =>
          alive &&
          setResult({ query, error: err instanceof ApiError ? err.message : 'Não foi possível carregar os produtos.' }),
      )
    return () => {
      alive = false
    }
  }, [query, page, search, status])

  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1
  const filtered = !!search || !!status

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <h1>Produtos</h1>
          <p>
            {data
              ? `${data.total} ${data.total === 1 ? 'produto' : 'produtos'}${filtered ? ' encontrados' : ''}`
              : 'Carregando…'}
          </p>
        </div>
        <div className="page-head-actions">
          <Link className="btn btn-primary" to="/produtos/novo">
            <Icon name="plus" size={16} strokeWidth={2.2} /> Novo produto
          </Link>
        </div>
      </div>

      <section className="card reveal" style={stagger(1)}>
        <div className="list-tools">
          <label className="search">
            <Icon name="search" size={17} strokeWidth={2} />
            <span className="sr-only">Buscar produtos</span>
            <input
              type="search"
              placeholder="Buscar por nome ou SKU"
              value={typed}
              onChange={(e) => onType(e.target.value)}
            />
          </label>
          <div className="toggle-chips" role="group" aria-label="Filtrar por situação">
            {filters.map((f) => (
              <button
                key={f.value}
                type="button"
                className="toggle-chip"
                aria-pressed={status === f.value}
                onClick={() => update({ status: f.value, pagina: '' })}
              >
                {f.label}
              </button>
            ))}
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
        ) : data.items.length === 0 ? (
          <div className="empty">
            <span className="empty-icon">
              <Icon name="tag" size={26} />
            </span>
            <h2>{filtered ? 'Nada encontrado' : 'Nenhum produto ainda'}</h2>
            <p>
              {filtered
                ? 'Tente outra busca ou outro filtro.'
                : 'Cadastre o primeiro produto com fotos, preço e variações.'}
            </p>
            {!filtered && (
              <Link to="/produtos/novo" className="btn btn-primary btn-sm">
                Cadastrar produto
              </Link>
            )}
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Produto</th>
                    <th>Situação</th>
                    <th className="right">Preço</th>
                    <th className="right">Estoque</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((p, i) => (
                    <tr
                      key={p.id}
                      className="clickable"
                      style={stagger(i)}
                      onClick={() => navigate(`/produtos/${p.id}`)}
                    >
                      <td>
                        <span className="cell-product">
                          {p.cover ? (
                            <img src={p.cover} alt="" loading="lazy" />
                          ) : (
                            <span className="no-img">
                              <Icon name="tag" size={18} />
                            </span>
                          )}
                          <span>
                            <Link to={`/produtos/${p.id}`} onClick={(e) => e.stopPropagation()}>
                              <strong>{p.name}</strong>
                            </Link>
                            <small>
                              {p.variantsCount} {p.variantsCount === 1 ? 'variação' : 'variações'}
                            </small>
                          </span>
                        </span>
                      </td>
                      <td>
                        <span className={statusChip[p.status]}>{statusLabel[p.status]}</span>
                      </td>
                      <td className="right num">{p.variantsCount ? price(p.priceRange) : '—'}</td>
                      <td className="right num">
                        {p.lowStock && <span className="chip chip-soft" style={{ marginRight: 8 }}>baixo</span>}
                        {p.stockTotal}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {pages > 1 && (
              <div className="pager">
                <span>
                  Página {page} de {pages}
                </span>
                <div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={page <= 1}
                    onClick={() => update({ pagina: String(page - 1) })}
                  >
                    Anterior
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={page >= pages}
                    onClick={() => update({ pagina: String(page + 1) })}
                  >
                    Próxima
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </>
  )
}
