import { type FormEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Icon } from '../components/Icon.tsx'
import { ApiError } from '../lib/api.ts'
import type { Page } from '../lib/catalog.ts'
import { stagger } from '../lib/motion.ts'
import {
  type AdjustType,
  adjustStock,
  listMovements,
  listStock,
  type Movement,
  movementLabel,
  type Reason,
  reasonLabel,
  reasonsFor,
  setMinStock,
  type StockRow,
} from '../lib/stock.ts'

const intFmt = new Intl.NumberFormat('pt-BR')
const dateFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

/** Resultado de uma carga guardado junto da consulta que o gerou (trocar filtro já mostra "carregando"). */
type Loaded<T> = { query: string; data?: T; error?: string } | null

function useLoad<T>(query: string, load: () => Promise<T>, fallback: string) {
  const [result, setResult] = useState<Loaded<T>>(null)
  const loader = useRef(load)
  useLayoutEffect(() => {
    loader.current = load
  })
  useEffect(() => {
    let alive = true
    loader
      .current()
      .then((data) => alive && setResult({ query, data }))
      .catch((err) => alive && setResult({ query, error: err instanceof ApiError ? err.message : fallback }))
    return () => {
      alive = false
    }
  }, [query, fallback])
  const current = result?.query === query ? result : null
  return { data: current?.data ?? null, error: current?.error ?? '', set: (data: T) => setResult({ query, data }) }
}

export function Stock() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('aba') === 'movimentacoes' ? 'movimentacoes' : 'saldos'
  const [version, setVersion] = useState(0)
  const [adjusting, setAdjusting] = useState<StockRow | null>(null)

  const lowCount = useLoad(`low:${version}`, () => listStock({ page: 1, low: true, limit: 1 }), '')
  const allCount = useLoad(`all:${version}`, () => listStock({ page: 1, limit: 1 }), '')

  function update(next: Record<string, string>) {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      if (v) p.set(k, v)
      else p.delete(k)
    }
    setParams(p, { replace: true })
  }

  const low = lowCount.data?.total
  const total = allCount.data?.total

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <h1>Estoque</h1>
          <p>
            {total == null
              ? 'Carregando…'
              : `${intFmt.format(total)} ${total === 1 ? 'variação' : 'variações'}${
                  low ? ` · ${low} com estoque baixo` : ''
                }`}
          </p>
        </div>
        <div className="page-head-actions">
          <div className="toggle-chips" role="tablist" aria-label="Visão do estoque">
            <button
              type="button"
              role="tab"
              className="toggle-chip"
              aria-selected={tab === 'saldos'}
              aria-pressed={tab === 'saldos'}
              onClick={() => update({ aba: '', pagina: '' })}
            >
              Saldos
            </button>
            <button
              type="button"
              role="tab"
              className="toggle-chip"
              aria-selected={tab === 'movimentacoes'}
              aria-pressed={tab === 'movimentacoes'}
              onClick={() => update({ aba: 'movimentacoes', pagina: '', busca: '', baixo: '' })}
            >
              Movimentações
            </button>
          </div>
        </div>
      </div>

      {tab === 'saldos' ? (
        <Balances params={params} update={update} version={version} onAdjust={setAdjusting} onChange={() => setVersion((v) => v + 1)} />
      ) : (
        <Movements params={params} update={update} version={version} />
      )}

      {adjusting && (
        <AdjustDialog
          row={adjusting}
          onClose={() => setAdjusting(null)}
          onDone={() => setVersion((v) => v + 1)}
        />
      )}
    </>
  )
}

type ListProps = {
  params: URLSearchParams
  update: (next: Record<string, string>) => void
  version: number
}

function Balances({
  params,
  update,
  version,
  onAdjust,
  onChange,
}: ListProps & { onAdjust: (row: StockRow) => void; onChange: () => void }) {
  const search = params.get('busca') ?? ''
  const lowOnly = params.get('baixo') === '1'
  const page = Math.max(1, Number(params.get('pagina')) || 1)
  const [typed, setTyped] = useState(search)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const { data, error, set } = useLoad<Page<StockRow>>(
    JSON.stringify([page, search, lowOnly, version]),
    () => listStock({ page, search: search || undefined, low: lowOnly }),
    'Não foi possível carregar o estoque.',
  )

  function onType(value: string) {
    setTyped(value)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => update({ busca: value.trim(), pagina: '' }), 300)
  }

  async function saveMin(row: StockRow, minStock: number) {
    const res = await setMinStock(row.variantId, minStock)
    if (data) {
      set({
        ...data,
        items: data.items.map((r) => (r.variantId === row.variantId ? { ...r, minStock: res.minStock, lowStock: res.lowStock } : r)),
      })
    }
    if (res.lowStock !== row.lowStock) onChange()
  }

  const filtered = !!search || lowOnly

  return (
    <section className="card reveal" style={stagger(1)}>
      <div className="list-tools">
        <label className="search">
          <Icon name="search" size={17} strokeWidth={2} />
          <span className="sr-only">Buscar no estoque</span>
          <input type="search" placeholder="Buscar por produto ou SKU" value={typed} onChange={(e) => onType(e.target.value)} />
        </label>
        <div className="toggle-chips">
          <button
            type="button"
            className="toggle-chip"
            aria-pressed={lowOnly}
            onClick={() => update({ baixo: lowOnly ? '' : '1', pagina: '' })}
          >
            Só estoque baixo
          </button>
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
            <Icon name="box" size={26} />
          </span>
          <h2>{lowOnly && !search ? 'Nada com estoque baixo' : filtered ? 'Nada encontrado' : 'Sem produtos no estoque'}</h2>
          <p>
            {lowOnly && !search
              ? 'Defina o estoque mínimo de cada variação para ser avisado antes de acabar.'
              : filtered
                ? 'Tente outra busca.'
                : 'O estoque aparece aqui assim que você cadastrar produtos.'}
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
            <table className="table stock-table">
              <thead>
                <tr>
                  <th>Produto</th>
                  <th className="right">Disponível</th>
                  <th className="right">Reservado</th>
                  <th className="right">Físico</th>
                  <th className="right">Mínimo</th>
                  <th className="right">
                    <span className="sr-only">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((r, i) => (
                  <tr key={r.variantId} style={stagger(i)} data-low={r.lowStock || undefined}>
                    <td>
                      <span className="cell-product">
                        {r.cover ? (
                          <img src={r.cover} alt="" loading="lazy" />
                        ) : (
                          <span className="no-img">
                            <Icon name="tag" size={18} />
                          </span>
                        )}
                        <span>
                          <Link to={`/produtos/${r.productId}`}>
                            <strong>{r.productName}</strong>
                          </Link>
                          <small>
                            {r.variantLabel}
                            {r.sku ? ` · ${r.sku}` : ''}
                          </small>
                        </span>
                      </span>
                    </td>
                    <td className="right num">
                      {r.lowStock && <span className="chip chip-solid" style={{ marginRight: 8 }}>baixo</span>}
                      <strong className="qty">{intFmt.format(r.available)}</strong>
                    </td>
                    <td className="right num muted">{intFmt.format(r.reserved)}</td>
                    <td className="right num">{intFmt.format(r.stock)}</td>
                    <td className="right">
                      <MinStockInput row={r} onSave={saveMin} />
                    </td>
                    <td className="right">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onAdjust(r)}>
                        Ajustar
                      </button>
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
  )
}

/** Estoque mínimo editável na própria linha: salva ao sair do campo ou com Enter. */
function MinStockInput({ row, onSave }: { row: StockRow; onSave: (row: StockRow, min: number) => Promise<void> }) {
  const [value, setValue] = useState(String(row.minStock))
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')

  async function commit() {
    const n = Number(value || 0)
    if (!Number.isInteger(n) || n < 0) {
      setValue(String(row.minStock))
      return
    }
    if (n === row.minStock) return
    setState('saving')
    try {
      await onSave(row, n)
      setState('saved')
      setTimeout(() => setState('idle'), 1500)
    } catch {
      setState('error')
      setValue(String(row.minStock))
    }
  }

  return (
    <span className="min-stock" data-state={state}>
      <span className="input input-sm narrow">
        <input
          aria-label={`Estoque mínimo de ${row.productName} ${row.variantLabel}`}
          inputMode="numeric"
          value={value}
          onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
        />
      </span>
      <span className="min-stock-state" aria-live="polite">
        {state === 'saved' ? <Icon name="check" size={14} strokeWidth={2.6} /> : state === 'error' ? '!' : ''}
      </span>
    </span>
  )
}

function Movements({ params, update, version }: ListProps) {
  const page = Math.max(1, Number(params.get('pagina')) || 1)
  const { data, error } = useLoad<Page<Movement>>(
    JSON.stringify([page, version]),
    () => listMovements({ page }),
    'Não foi possível carregar as movimentações.',
  )

  return (
    <section className="card reveal" style={stagger(1)}>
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
            <Icon name="box" size={26} />
          </span>
          <h2>Nenhuma movimentação</h2>
          <p>Entradas, saídas, contagens e vendas aparecem aqui, com quem fez e quando.</p>
        </div>
      ) : (
        <>
          <MovementTable items={data.items} showProduct />
          <Pager page={page} total={data.total} limit={data.limit} update={update} />
        </>
      )}
    </section>
  )
}

function MovementTable({ items, showProduct }: { items: Movement[]; showProduct?: boolean }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Quando</th>
            {showProduct && <th>Produto</th>}
            <th>Movimento</th>
            <th className="right">Qtd.</th>
            <th className="right">Saldo</th>
            {showProduct && <th>Por</th>}
          </tr>
        </thead>
        <tbody>
          {items.map((m, i) => (
            <tr key={m.id} style={stagger(i)}>
              <td className="num" style={{ whiteSpace: 'nowrap' }}>
                {dateFmt.format(new Date(m.at))}
              </td>
              {showProduct && (
                <td>
                  <span className="cell-person">
                    <span>{m.productName}</span>
                    <small>{m.variantLabel}</small>
                  </span>
                </td>
              )}
              <td>
                <span className="cell-person">
                  <span>{movementLabel[m.type]}</span>
                  {(m.reason || m.note) && (
                    <small>{[m.reason && reasonLabel[m.reason], m.note].filter(Boolean).join(' · ')}</small>
                  )}
                </span>
              </td>
              <td className="right num delta" data-sign={m.delta > 0 ? '+' : m.delta < 0 ? '-' : '0'}>
                {m.delta > 0 ? `+${m.delta}` : m.delta}
              </td>
              <td className="right num">{intFmt.format(m.balanceAfter)}</td>
              {showProduct && <td className="muted">{m.user?.name || (m.orderId ? 'Pedido' : '—')}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Pager({ page, total, limit, update }: { page: number; total: number; limit: number; update: (n: Record<string, string>) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit))
  if (pages <= 1) return null
  return (
    <div className="pager">
      <span>
        Página {page} de {pages}
      </span>
      <div>
        <button type="button" className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => update({ pagina: String(page - 1) })}>
          Anterior
        </button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={page >= pages} onClick={() => update({ pagina: String(page + 1) })}>
          Próxima
        </button>
      </div>
    </div>
  )
}

const typeOptions: { value: AdjustType; label: string; hint: string }[] = [
  { value: 'in', label: 'Entrada', hint: 'Chegou mercadoria ou voltou uma devolução.' },
  { value: 'out', label: 'Saída', hint: 'Perda, avaria ou retirada fora de pedido.' },
  { value: 'set', label: 'Contagem', hint: 'Você contou o físico e quer corrigir o saldo.' },
]

function AdjustDialog({ row, onClose, onDone }: { row: StockRow; onClose: () => void; onDone: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [current, setCurrent] = useState(row)
  const [type, setType] = useState<AdjustType>('in')
  const [quantity, setQuantity] = useState('')
  const [reason, setReason] = useState<Reason>('compra')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [historyVersion, setHistoryVersion] = useState(0)

  const history = useLoad<Page<Movement>>(
    `${row.variantId}:${historyVersion}`,
    () => listMovements({ page: 1, variantId: row.variantId, limit: 6 }),
    '',
  )

  useEffect(() => {
    ref.current?.showModal()
  }, [])

  const qty = quantity === '' ? null : Number(quantity)
  const after =
    qty == null ? null : type === 'in' ? current.stock + qty : type === 'out' ? current.stock - qty : qty
  const invalid =
    qty == null
      ? ''
      : type === 'out' && qty > current.available
        ? `Há só ${current.available} disponível(is).`
        : type === 'set' && qty < current.reserved
          ? `Há ${current.reserved} reservada(s) em pedidos; o mínimo é ${current.reserved}.`
          : type !== 'set' && qty === 0
            ? 'Informe uma quantidade maior que zero.'
            : ''

  function pickType(t: AdjustType) {
    setType(t)
    setReason(reasonsFor[t][0]!)
    setError('')
    setDone('')
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (qty == null) return setError('Informe a quantidade.')
    if (invalid) return setError(invalid)
    setSaving(true)
    setError('')
    try {
      const res = await adjustStock({ variantId: row.variantId, type, quantity: qty, reason, note: note.trim() })
      setCurrent((c) => ({ ...c, ...res }))
      setDone(`Saldo atualizado: ${res.stock} no físico, ${res.available} disponível(is).`)
      setQuantity('')
      setNote('')
      setHistoryVersion((v) => v + 1)
      onDone()
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields.quantity ? `${err.message}` : err.message) : 'Não foi possível ajustar agora.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog ref={ref} className="sheet" onClose={onClose} onCancel={onClose} aria-labelledby={`${id}-title`}>
      <form method="dialog" className="sheet-close">
        <button type="submit" className="icon-btn" aria-label="Fechar">
          ×
        </button>
      </form>
      <header className="sheet-head">
        <span className="kpi-label">Ajustar estoque</span>
        <h2 id={`${id}-title`}>{current.productName}</h2>
        <p className="muted">
          {current.variantLabel}
          {current.sku ? ` · ${current.sku}` : ''}
        </p>
        <div className="sheet-stats">
          <div>
            <span>Físico</span>
            <strong className="num">{current.stock}</strong>
          </div>
          <div>
            <span>Reservado</span>
            <strong className="num">{current.reserved}</strong>
          </div>
          <div>
            <span>Disponível</span>
            <strong className="num">{current.available}</strong>
          </div>
        </div>
      </header>

      <form className="form-stack" onSubmit={onSubmit} noValidate>
        {error && (
          <div className="form-alert" role="alert">
            <Icon name="alert" size={18} />
            {error}
          </div>
        )}
        {done && (
          <span className="form-ok" role="status">
            <Icon name="check" size={16} strokeWidth={2.6} /> {done}
          </span>
        )}
        <div className="field">
          <span className="field-label">Tipo</span>
          <div className="toggle-chips" role="group" aria-label="Tipo de ajuste">
            {typeOptions.map((t) => (
              <button
                key={t.value}
                type="button"
                className="toggle-chip"
                aria-pressed={type === t.value}
                onClick={() => pickType(t.value)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <span className="field-hint">{typeOptions.find((t) => t.value === type)?.hint}</span>
        </div>
        <div className="form-row">
          <div className="field" data-invalid={invalid ? '' : undefined}>
            <label htmlFor={`${id}-qty`}>{type === 'set' ? 'Quantidade contada' : 'Quantidade'}</label>
            <div className="input input-sm">
              <input
                id={`${id}-qty`}
                inputMode="numeric"
                autoFocus
                value={quantity}
                onChange={(e) => {
                  setQuantity(e.target.value.replace(/\D/g, '').slice(0, 7))
                  setError('')
                  setDone('')
                }}
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor={`${id}-reason`}>Motivo</label>
            <div className="input input-sm select">
              <select id={`${id}-reason`} value={reason} onChange={(e) => setReason(e.target.value as Reason)}>
                {reasonsFor[type].map((r) => (
                  <option key={r} value={r}>
                    {reasonLabel[r]}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
        <div className="field">
          <label htmlFor={`${id}-note`}>Observação</label>
          <div className="input input-sm">
            <input
              id={`${id}-note`}
              placeholder="Opcional. Ex.: NF 1234, fornecedor X"
              maxLength={300}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>
        <div className="sheet-preview" data-invalid={invalid ? '' : undefined}>
          {after == null ? (
            'Informe a quantidade para ver o novo saldo.'
          ) : invalid ? (
            invalid
          ) : (
            <>
              Físico passa de <strong className="num">{current.stock}</strong> para{' '}
              <strong className="num">{after}</strong>
            </>
          )}
        </div>
        <div className="form-actions">
          <button type="submit" className="btn btn-primary btn-sm" disabled={saving || qty == null || !!invalid}>
            {saving ? 'Salvando…' : 'Confirmar ajuste'}
          </button>
        </div>
      </form>

      <section className="sheet-history">
        <h3>Últimas movimentações</h3>
        {!history.data ? (
          <div className="loading-block" style={{ minHeight: 80 }}>
            <span className="spinner" aria-label="Carregando" />
          </div>
        ) : history.data.items.length === 0 ? (
          <p className="muted">Nada ainda.</p>
        ) : (
          <MovementTable items={history.data.items} />
        )}
      </section>
    </dialog>
  )
}
