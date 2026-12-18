import { useId, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Icon, type IconName } from '../../components/Icon.tsx'
import { Segmented } from '../../components/Segmented.tsx'
import { ApiError } from '../../lib/api.ts'
import { downloadReport, listStores, reportCounts, type ReportCounts, type ReportKind } from '../../lib/admin.ts'
import { stagger } from '../../lib/motion.ts'
import { toast } from '../../lib/toast.ts'
import { useLoad } from '../../lib/useLoad.ts'

type Preset = 'mes' | 'mes-passado' | '30' | '90' | 'ano' | 'outro'

const presets: { value: Preset; label: string }[] = [
  { value: 'mes', label: 'Este mês' },
  { value: 'mes-passado', label: 'Mês passado' },
  { value: '30', label: '30 dias' },
  { value: '90', label: '90 dias' },
  { value: 'ano', label: 'Este ano' },
  { value: 'outro', label: 'Escolher datas' },
]

/** AAAA-MM-DD no fuso do navegador (a equipe da Opta está no Brasil). */
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const br = (s: string) => s.split('-').reverse().join('/')

function presetRange(p: Exclude<Preset, 'outro'>, today = new Date()) {
  const y = today.getFullYear()
  const m = today.getMonth()
  const back = (days: number) => new Date(y, m, today.getDate() - days + 1)
  switch (p) {
    case 'mes':
      return { from: iso(new Date(y, m, 1)), to: iso(today) }
    case 'mes-passado':
      return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) }
    case '30':
      return { from: iso(back(30)), to: iso(today) }
    case '90':
      return { from: iso(back(90)), to: iso(today) }
    case 'ano':
      return { from: iso(new Date(y, 0, 1)), to: iso(today) }
  }
}

type Report = {
  kind: Exclude<ReportKind, 'completo'>
  icon: IconName
  title: string
  body: string
  count: (c: ReportCounts) => string
  columns: string
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`

const reports: Report[] = [
  {
    kind: 'pedidos',
    icon: 'bag',
    title: 'Pedidos',
    body: 'Um pedido por linha, de todos os status, com cliente, valores, pagamento e a comissão da Opta.',
    count: (c) => plural(c.orders, 'pedido', 'pedidos'),
    columns: 'Status, cliente, e-mail, CPF, produtos, frete, desconto, cupom, total, pagamento, comissões, líquido da loja',
  },
  {
    kind: 'itens',
    icon: 'tag',
    title: 'Itens vendidos',
    body: 'Cada produto de cada pedido: para ver o que mais sai em cada loja.',
    count: (c) => plural(c.items, 'item', 'itens'),
    columns: 'Pedido, produto, variação, SKU, quantidade, preço unitário, total',
  },
  {
    kind: 'clientes',
    icon: 'users',
    title: 'Clientes',
    body: 'O cadastro inteiro de clientes das lojas, com a conta e o histórico de compras. Não depende do período.',
    count: (c) => plural(c.customers, 'cliente', 'clientes'),
    columns: 'Contato, CPF, cidade, conta na loja, como entra, aceite dos termos, compras, total gasto',
  },
  {
    kind: 'financeiro',
    icon: 'money',
    title: 'Financeiro',
    body: 'Por loja e por mês: vendas, frete, descontos, comissão da Opta, comissão de parceiros e o líquido.',
    count: (c) => plural(c.months, 'linha (loja e mês)', 'linhas (loja e mês)'),
    columns: 'Pedidos pagos, itens, bruto, comissões, líquido, ticket médio, Pix, cartão, cancelados',
  },
  {
    kind: 'entregas',
    icon: 'truck',
    title: 'Entregas',
    body: 'Pedidos pagos e a situação do envio, com a previsão pelo prazo da transportadora e os atrasos.',
    count: (c) => plural(c.deliveries, 'entrega', 'entregas'),
    columns: 'Situação, destino, transportadora, rastreio, enviado, previsto, entregue, dias até enviar, atrasada',
  },
  {
    kind: 'lojas',
    icon: 'store',
    title: 'Lojas',
    body: 'Uma linha por loja: dona, contato, configuração, pagamentos e as vendas no período e no total.',
    count: (c) => plural(c.stores, 'loja', 'lojas'),
    columns: 'Situação, dona, CNPJ, contato, configuração, Asaas, produtos, clientes, vendas, comissão',
  },
]

/** Relatórios em Excel: de uma loja ou de todas, no período escolhido. */
export function AdminReports() {
  const id = useId()
  const [params, setParams] = useSearchParams()
  const rawPreset = params.get('periodo') as Preset | null
  const preset = presets.some((p) => p.value === rawPreset) ? rawPreset! : 'mes'
  const store = params.get('loja') ?? ''
  const custom = { from: params.get('de') ?? '', to: params.get('ate') ?? '' }
  const range = preset === 'outro' ? custom : presetRange(preset)
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(range.from) && /^\d{4}-\d{2}-\d{2}$/.test(range.to) && range.from <= range.to
  const query = { from: range.from, to: range.to, store: store || undefined }
  const [busy, setBusy] = useState<ReportKind | null>(null)

  const stores = useLoad('stores', () => listStores({ page: 1, status: 'all', sort: 'name', limit: 100 }), '')
  const counts = useLoad(valid ? JSON.stringify(query) : 'invalido', () => (valid ? reportCounts(query) : Promise.resolve(null)), '')
  const storeName = stores.data?.items.find((s) => s.id === store)?.name

  function update(next: Record<string, string>) {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      if (v) p.set(k, v)
      else p.delete(k)
    }
    setParams(p, { replace: true })
  }

  function choosePreset(p: Preset) {
    // Ao escolher datas, começa pelo período que estava na tela.
    if (p === 'outro' && preset !== 'outro') update({ periodo: p, de: range.from, ate: range.to })
    else update({ periodo: p === 'mes' ? '' : p, de: '', ate: '' })
  }

  async function onDownload(kind: ReportKind) {
    if (!valid || busy) return
    setBusy(kind)
    try {
      const name = await downloadReport(kind, query)
      toast(`Planilha baixada: ${name}`)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Não foi possível gerar a planilha agora.')
    } finally {
      setBusy(null)
    }
  }

  const c = counts.data
  const scope = `${storeName ?? 'Todas as lojas'}, ${valid ? `${br(range.from)} a ${br(range.to)}` : 'período inválido'}`

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <h1>Relatórios</h1>
          <p>Baixe em Excel os dados das lojas parceiras: de uma loja ou de todas, no período que escolher.</p>
        </div>
      </div>

      <section className="card report-filters reveal" style={stagger(1)}>
        <div className="field">
          <label htmlFor={`${id}-store`}>Loja</label>
          <div className="input input-sm select">
            <select id={`${id}-store`} value={store} onChange={(e) => update({ loja: e.target.value })}>
              <option value="">Todas as lojas{stores.data ? ` (${stores.data.total})` : ''}</option>
              {stores.data?.items.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.status === 'suspended' ? ' (suspensa)' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="field">
          <span className="field-label">Período</span>
          <Segmented scroll label="Período" options={presets} value={preset} onChange={choosePreset} />
        </div>
        {preset === 'outro' && (
          <div className="report-dates">
            <div className="field">
              <label htmlFor={`${id}-from`}>De</label>
              <div className="input input-sm">
                <input id={`${id}-from`} type="date" value={custom.from} max={custom.to || undefined} onChange={(e) => update({ de: e.target.value })} />
              </div>
            </div>
            <div className="field">
              <label htmlFor={`${id}-to`}>Até</label>
              <div className="input input-sm">
                <input id={`${id}-to`} type="date" value={custom.to} min={custom.from || undefined} onChange={(e) => update({ ate: e.target.value })} />
              </div>
            </div>
          </div>
        )}
        {!valid && (
          <div className="form-alert" role="alert">
            <Icon name="alert" size={18} />
            Escolha as duas datas, com a inicial antes da final.
          </div>
        )}
      </section>

      <section className="card card-dark report-hero reveal" style={stagger(2)}>
        <div>
          <span className="kpi-label">Relatório completo</span>
          <h2>Tudo numa planilha só</h2>
          <p>
            Uma aba para cada assunto: resumo, lojas, pedidos, itens vendidos, clientes, financeiro e entregas.
            <br />
            <strong>{scope}</strong>
          </p>
        </div>
        <button type="button" className="btn btn-invert" disabled={!valid || !!busy} onClick={() => void onDownload('completo')}>
          <Icon name="download" size={16} strokeWidth={2} />
          {busy === 'completo' ? 'Gerando…' : 'Baixar Excel'}
        </button>
      </section>

      <ul className="report-grid">
        {reports.map((r, i) => (
          <li key={r.kind} className="card report-card reveal" style={stagger(i + 3)}>
            <div className="report-card-head">
              <span className="kpi-icon">
                <Icon name={r.icon} />
              </span>
              <div>
                <h2>{r.title}</h2>
                <span className="muted num">{!valid ? '—' : c ? r.count(c) : 'contando…'}</span>
              </div>
            </div>
            <p>{r.body}</p>
            <p className="report-columns">
              <span className="muted">Colunas: </span>
              {r.columns}
            </p>
            <button type="button" className="btn btn-ghost btn-sm" disabled={!valid || !!busy} onClick={() => void onDownload(r.kind)}>
              <Icon name="download" size={15} strokeWidth={2} />
              {busy === r.kind ? 'Gerando…' : 'Baixar Excel'}
            </button>
          </li>
        ))}
      </ul>

      <p className="report-privacy reveal" style={stagger(10)}>
        <Icon name="lock" size={16} />
        <span>
          As planilhas trazem dados pessoais dos clientes das lojas (nome, e-mail, telefone, CPF e endereço). Guarde em lugar seguro e não
          compartilhe fora da Opta. Cada download fica registrado com quem baixou e o período.
        </span>
      </p>
    </>
  )
}
