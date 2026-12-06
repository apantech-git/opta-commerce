import { formatBRL } from '@opta/shared'
import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Icon, type IconName } from '../components/Icon.tsx'
import { Pager } from '../components/Pager.tsx'
import { Segmented } from '../components/Segmented.tsx'
import { Stat } from '../components/Stat.tsx'
import { ApiError } from '../lib/api.ts'
import type { Page } from '../lib/catalog.ts'
import { stagger } from '../lib/motion.ts'
import { toast } from '../lib/toast.ts'
import { useLoad } from '../lib/useLoad.ts'
import {
  type AdjustType,
  adjustStock,
  listMovements,
  listStock,
  type Movement,
  type MovementType,
  movementLabel,
  type Reason,
  reasonLabel,
  reasonsFor,
  setMinStock,
  stockSummary,
  type StockRow,
} from '../lib/stock.ts'

const intFmt = new Intl.NumberFormat('pt-BR')
const dateFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const timeFmt = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })
const dayFmt = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })

export function Stock() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('aba') === 'movimentacoes' ? 'movimentacoes' : 'saldos'
  const [version, setVersion] = useState(0)
  const [adjusting, setAdjusting] = useState<StockRow | null>(null)
  // Variação que acabou de mudar (pisca de leve para o olho achar).
  const [flash, setFlash] = useState<string | null>(null)
  function flashRow(id: string) {
    setFlash(id)
    setTimeout(() => setFlash((f) => (f === id ? null : f)), 1600)
  }

  const summary = useLoad(`summary:${version}`, stockSummary, '')
  const s = summary.data
  const lowOnly = params.get('baixo') === '1'

  // Trocar de aba usa a mesma transição da navegação (a aba antiga some rápido).
  function update(next: Record<string, string>, viewTransition = false) {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      if (v) p.set(k, v)
      else p.delete(k)
    }
    setParams(p, { replace: true, viewTransition })
  }

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <h1>Estoque</h1>
          <p>
            {s ? `${intFmt.format(s.variants)} ${s.variants === 1 ? 'variação' : 'variações'} à venda` : 'Carregando…'}
          </p>
        </div>
        <div className="page-head-actions">
          <Segmented
            role="tablist"
            label="Visão do estoque"
            options={[
              { value: 'saldos', label: 'Prateleiras' },
              { value: 'movimentacoes', label: 'Movimentações' },
            ]}
            value={tab}
            onChange={(v) =>
              update(v === 'saldos' ? { aba: '', pagina: '' } : { aba: 'movimentacoes', pagina: '', busca: '', baixo: '' }, true)
            }
          />
        </div>
      </div>

      <div className="grid grid-kpi stat-row">
        <Stat i={1} icon="box" label="Unidades no estoque" value={s?.units ?? null} note={s ? `${intFmt.format(s.reserved)} reservadas em pedidos` : undefined} />
        <Stat i={2} icon="money" label="Valor à venda" value={s?.valueCents ?? null} format={(v) => formatBRL(Math.round(v))} note="disponível × preço de venda" />
        <Stat
          i={3}
          icon="alert"
          label="Estoque baixo"
          value={s?.low ?? null}
          note={lowOnly ? 'Mostrando só esses · tocar para ver tudo' : 'no mínimo ou abaixo · tocar para filtrar'}
          active={lowOnly && tab === 'saldos'}
          onClick={() => update({ aba: '', baixo: lowOnly ? '' : '1', pagina: '' }, true)}
        />
        <Stat i={4} icon="x" label="Esgotados" value={s?.out ?? null} note="sem unidade disponível" />
      </div>

      {tab === 'saldos' ? (
        <Shelves
          params={params}
          update={update}
          version={version}
          flash={flash}
          onFlash={flashRow}
          onAdjust={setAdjusting}
          onChange={() => setVersion((v) => v + 1)}
        />
      ) : (
        <Movements params={params} update={update} version={version} />
      )}

      {adjusting && (
        <AdjustDialog
          row={adjusting}
          onClose={() => setAdjusting(null)}
          onDone={(id) => {
            setVersion((v) => v + 1)
            flashRow(id)
          }}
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

type Shelf = { productId: string; productName: string; cover: string | null; rows: StockRow[] }

/** Agrupa as variações por produto, na ordem em que vieram. */
function toShelves(rows: StockRow[]): Shelf[] {
  const map = new Map<string, Shelf>()
  for (const r of rows) {
    let s = map.get(r.productId)
    if (!s) map.set(r.productId, (s = { productId: r.productId, productName: r.productName, cover: r.cover, rows: [] }))
    s.rows.push(r)
  }
  return [...map.values()]
}

/** Prateleiras: um cartão por produto, cada variação com a barra de nível e a marca do mínimo. */
function Shelves({
  params,
  update,
  version,
  flash,
  onFlash,
  onAdjust,
  onChange,
}: ListProps & {
  flash: string | null
  onFlash: (id: string) => void
  onAdjust: (row: StockRow) => void
  onChange: () => void
}) {
  const search = params.get('busca') ?? ''
  const lowOnly = params.get('baixo') === '1'
  const page = Math.max(1, Number(params.get('pagina')) || 1)
  const [typed, setTyped] = useState(search)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const { data, error, set } = useLoad<Page<StockRow>>(
    JSON.stringify([page, search, lowOnly, version]),
    () => listStock({ page, search: search || undefined, low: lowOnly, limit: 100 }),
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
    toast('Estoque mínimo atualizado')
    onFlash(row.variantId)
    if (res.lowStock !== row.lowStock) onChange()
  }

  const filtered = !!search || lowOnly
  const shelves = data ? toShelves(data.items) : []

  return (
    <>
      <div className="list-tools toolbar reveal" style={stagger(5)}>
        <label className="search">
          <Icon name="search" size={17} strokeWidth={2} />
          <span className="sr-only">Buscar no estoque</span>
          <input type="search" placeholder="Buscar por produto ou SKU" value={typed} onChange={(e) => onType(e.target.value)} />
        </label>
        <Segmented
          label="Filtrar prateleiras"
          options={[
            { value: 'todos', label: 'Todos' },
            { value: 'baixo', label: 'Estoque baixo' },
          ]}
          value={lowOnly ? 'baixo' : 'todos'}
          onChange={(v) => update({ baixo: v === 'baixo' ? '1' : '', pagina: '' })}
        />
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
      ) : shelves.length === 0 ? (
        <section className="card empty reveal">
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
            <Link viewTransition to="/produtos/novo" className="btn btn-primary btn-sm">
              Cadastrar produto
            </Link>
          )}
        </section>
      ) : (
        <>
          <div className="shelves">
            {shelves.map((shelf, si) => {
              const scale = Math.max(5, ...shelf.rows.map((r) => Math.max(r.available, r.minStock * 2))) * 1.1
              const units = shelf.rows.reduce((n, r) => n + r.available, 0)
              const lowRows = shelf.rows.filter((r) => r.lowStock).length
              return (
                <article key={shelf.productId} className="card shelf reveal" style={stagger(si + 6)}>
                  <header className="shelf-head">
                    {shelf.cover ? (
                      <img src={shelf.cover} alt="" loading="lazy" />
                    ) : (
                      <span className="no-img">
                        <Icon name="tag" size={18} />
                      </span>
                    )}
                    <div>
                      <Link viewTransition to={`/produtos/${shelf.productId}`}>
                        <strong>{shelf.productName}</strong>
                      </Link>
                      <small className="num">
                        {intFmt.format(units)} disponíveis · {shelf.rows.length} {shelf.rows.length === 1 ? 'variação' : 'variações'}
                      </small>
                    </div>
                    {lowRows > 0 && <span className="chip chip-solid">{lowRows} baixo</span>}
                  </header>
                  <ul className="shelf-rows">
                    {shelf.rows.map((r, ri) => (
                      <li
                        key={r.variantId}
                        data-low={r.lowStock || undefined}
                        data-out={r.available <= 0 || undefined}
                        data-flash={flash === r.variantId || undefined}
                      >
                        <div className="shelf-row-top">
                          <span className="shelf-label">
                            {r.variantLabel}
                            {r.sku && <small>{r.sku}</small>}
                          </span>
                          <span className="shelf-qty num">
                            <strong>{intFmt.format(r.available)}</strong> {r.available <= 0 ? 'esgotado' : 'disp.'}
                            {r.reserved > 0 && <small> · {r.reserved} reserv.</small>}
                          </span>
                        </div>
                        <div
                          className="level"
                          role="meter"
                          aria-label={`Disponível de ${r.variantLabel}`}
                          aria-valuenow={r.available}
                          aria-valuemin={0}
                          aria-valuemax={Math.round(scale)}
                          style={stagger(ri, {
                            '--w': `${Math.min(100, (Math.max(0, r.available) / scale) * 100).toFixed(1)}%`,
                            '--m': `${Math.min(100, (r.minStock / scale) * 100).toFixed(1)}%`,
                          })}
                        >
                          <i />
                          {r.minStock > 0 && <b title={`Mínimo ${r.minStock}`} />}
                        </div>
                        <div className="shelf-row-foot">
                          <span className="muted">Mínimo</span>
                          <MinStockInput row={r} onSave={saveMin} />
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onAdjust(r)}>
                            Ajustar
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </article>
              )
            })}
          </div>
          <Pager page={page} total={data.total} limit={data.limit} update={update} />
        </>
      )}
    </>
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

const movementIcon: Record<MovementType, IconName> = {
  initial: 'box',
  in: 'plus',
  out: 'minus',
  set: 'tools',
  sale: 'bag',
  reserve: 'lock',
  release: 'lock',
  cancel: 'x',
}

/** "Hoje", "Ontem" ou "quinta-feira, 4 de dezembro". */
function dayLabel(d: Date, now: Date) {
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(now) - day(d)) / 86_400_000)
  if (diff === 0) return 'Hoje'
  if (diff === 1) return 'Ontem'
  const s = dayFmt.format(d)
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Movimentações como linha do tempo, agrupadas por dia. */
function Movements({ params, update, version }: ListProps) {
  const page = Math.max(1, Number(params.get('pagina')) || 1)
  const [now] = useState(() => new Date())
  const { data, error } = useLoad<Page<Movement>>(
    JSON.stringify([page, version]),
    () => listMovements({ page, limit: 40 }),
    'Não foi possível carregar as movimentações.',
  )

  const days: { label: string; items: Movement[] }[] = []
  for (const m of data?.items ?? []) {
    const label = dayLabel(new Date(m.at), now)
    const last = days[days.length - 1]
    if (last?.label === label) last.items.push(m)
    else days.push({ label, items: [m] })
  }

  if (error) {
    return (
      <div className="form-alert" role="alert">
        <Icon name="alert" size={18} />
        {error}
      </div>
    )
  }
  if (!data) {
    return (
      <div className="loading-block">
        <span className="spinner" aria-label="Carregando" />
      </div>
    )
  }
  if (data.items.length === 0) {
    return (
      <section className="card empty reveal">
        <span className="empty-icon">
          <Icon name="box" size={26} />
        </span>
        <h2>Nenhuma movimentação</h2>
        <p>Entradas, saídas, contagens e vendas aparecem aqui, com quem fez e quando.</p>
      </section>
    )
  }

  let k = 0
  return (
    <section className="card feed reveal" style={stagger(5)}>
      {days.map((d) => (
        <div key={d.label} className="feed-day">
          <h3>{d.label}</h3>
          <ol>
            {d.items.map((m) => {
              const note = m.orderId ? '' : m.note
              return (
                <li key={m.id} className="feed-item" data-type={m.type} style={stagger(k++)}>
                  <span className="feed-icon" aria-hidden="true">
                    <Icon name={movementIcon[m.type]} size={16} strokeWidth={2.2} />
                  </span>
                  <div className="feed-body">
                    <p>
                      <strong>{movementLabel[m.type]}</strong>
                      <Link viewTransition to={`/produtos/${m.productId}`} className="feed-product">
                        {m.productName}
                      </Link>
                      <span className="muted">{m.variantLabel}</span>
                    </p>
                    <small>
                      {timeFmt.format(new Date(m.at))}
                      {m.orderId ? (
                        <>
                          {' · '}
                          <Link viewTransition className="link" to={`/pedidos/${m.orderId}`}>
                            {m.note || 'Pedido'}
                          </Link>
                        </>
                      ) : m.user?.name ? (
                        ` · ${m.user.name}`
                      ) : (
                        ''
                      )}
                      {[m.reason && reasonLabel[m.reason], note].filter(Boolean).map((t) => ` · ${t}`)}
                    </small>
                  </div>
                  <span className="feed-delta num" data-sign={m.delta > 0 ? '+' : m.delta < 0 ? '-' : '0'}>
                    {m.delta > 0 ? `+${m.delta}` : m.delta}
                  </span>
                  <small className="feed-balance num">saldo {intFmt.format(m.balanceAfter)}</small>
                </li>
              )
            })}
          </ol>
        </div>
      ))}
      <Pager page={page} total={data.total} limit={data.limit} update={update} />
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
                  {(m.reason || (m.note && !(showProduct && m.orderId))) && (
                    <small>{[m.reason && reasonLabel[m.reason], !(showProduct && m.orderId) && m.note].filter(Boolean).join(' · ')}</small>
                  )}
                </span>
              </td>
              <td className="right num delta" data-sign={m.delta > 0 ? '+' : m.delta < 0 ? '-' : '0'}>
                {m.delta > 0 ? `+${m.delta}` : m.delta}
              </td>
              <td className="right num">{intFmt.format(m.balanceAfter)}</td>
              {showProduct && (
                <td className="muted">
                  {m.orderId ? (
                    <Link viewTransition className="link" to={`/pedidos/${m.orderId}`}>
                      {m.note || 'Pedido'}
                    </Link>
                  ) : (
                    m.user?.name || '—'
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const typeOptions: { value: AdjustType; label: string; hint: string }[] = [
  { value: 'in', label: 'Entrada', hint: 'Chegou mercadoria ou voltou uma devolução.' },
  { value: 'out', label: 'Saída', hint: 'Perda, avaria ou retirada fora de pedido.' },
  { value: 'set', label: 'Contagem', hint: 'Você contou o físico e quer corrigir o saldo.' },
]

function AdjustDialog({ row, onClose, onDone }: { row: StockRow; onClose: () => void; onDone: (variantId: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [current, setCurrent] = useState(row)
  const [type, setType] = useState<AdjustType>('in')
  const [quantity, setQuantity] = useState('')
  const [reason, setReason] = useState<Reason>('compra')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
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
      toast(`Estoque ajustado: ${res.available} disponível(is)`)
      setQuantity('')
      setNote('')
      setHistoryVersion((v) => v + 1)
      onDone(row.variantId)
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
        <div className="field">
          <span className="field-label">Tipo</span>
          <Segmented label="Tipo de ajuste" options={typeOptions} value={type} onChange={pickType} />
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
