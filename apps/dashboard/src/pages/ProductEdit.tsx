import { type DragEvent, type FormEvent, useEffect, useId, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { Icon } from '../components/Icon.tsx'
import { Segmented } from '../components/Segmented.tsx'
import { ApiError } from '../lib/api.ts'
import {
  archiveProduct,
  type Category,
  createCategory,
  createProduct,
  getProduct,
  listCategories,
  type Product,
  type ProductPayload,
  type ProductStatus,
  statusLabel,
  updateProduct,
  uploadImage,
  type Variant,
} from '../lib/catalog.ts'
import { centsToInput, parseBRL } from '../lib/money.ts'
import { stagger } from '../lib/motion.ts'
import { toast } from '../lib/toast.ts'

const MAX_IMAGES = 12
const MAX_OPTIONS = 3
const MAX_VARIANTS = 100

type OptionDraft = { name: string; values: string }
type Row = { id?: string; sku: string; price: string; compareAt: string; weight: string; stock: string; current?: number }
type Combo = Record<string, string>

const emptyRow = (): Row => ({ sku: '', price: '', compareAt: '', weight: '', stock: '0' })

/** "P, M,  G, M" -> ["P", "M", "G"] */
const splitValues = (text: string) => [
  ...new Set(
    text
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean),
  ),
]

/** Todas as combinações das opções (Cor x Tamanho...). Sem opções, uma combinação vazia. */
function combinations(options: { name: string; values: string[] }[]): Combo[] {
  return options.reduce<Combo[]>(
    (acc, o) => acc.flatMap((c) => o.values.map((v) => ({ ...c, [o.name]: v }))),
    [{}],
  )
}

const comboKey = (c: Combo) =>
  Object.entries(c)
    .map(([k, v]) => `${k}=${v}`)
    .join('|')

const comboLabel = (c: Combo) => Object.values(c).join(' / ') || 'Única'

const rowFromVariant = (v: Variant): Row => ({
  id: v.id,
  sku: v.sku ?? '',
  price: centsToInput(v.priceCents),
  compareAt: centsToInput(v.compareAtPriceCents),
  weight: v.weightGrams == null ? '' : String(v.weightGrams),
  stock: String(v.stock),
  current: v.stock,
})

/** Nomes amigáveis para os campos que a API aponta nos erros. */
const fieldLabel: Record<string, string> = {
  name: 'Nome',
  description: 'Descrição',
  options: 'Opções',
  categoryIds: 'Categorias',
  images: 'Fotos',
  priceCents: 'preço',
  compareAtPriceCents: 'preço "de"',
  sku: 'SKU',
  weightGrams: 'peso',
  stock: 'estoque',
}

export function ProductEdit() {
  const { id } = useParams()
  const isNew = !id
  const navigate = useNavigate()
  const uid = useId()

  const [loaded, setLoaded] = useState<Product | null>(null)
  const [loadError, setLoadError] = useState('')

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [status, setStatus] = useState<ProductStatus>('draft')
  const [featured, setFeatured] = useState(false)
  const [subscription, setSubscription] = useState(false)
  const [images, setImages] = useState<{ id: string; url: string; alt: string }[]>([])
  const [uploading, setUploading] = useState(0)
  const [imageError, setImageError] = useState('')
  const [drag, setDrag] = useState(false)
  const [categories, setCategories] = useState<Category[]>([])
  const [categoryIds, setCategoryIds] = useState<string[]>([])
  const [newCategory, setNewCategory] = useState('')
  const [options, setOptions] = useState<OptionDraft[]>([])
  const [rows, setRows] = useState<Record<string, Row>>({ '': emptyRow() })
  /** Variações desativadas antes: se a combinação voltar, reaproveitamos a mesma (e o histórico de estoque). */
  const [inactive, setInactive] = useState<Record<string, Row>>({})
  const [bulkPrice, setBulkPrice] = useState('')

  const [saving, setSaving] = useState(false)
  // Depois de criar, a página reabre no endereço do produto: o aviso "Salvo" vem junto.
  const location = useLocation()
  const [saved, setSaved] = useState(() => (location.state as { saved?: boolean } | null)?.saved === true)
  const [errors, setErrors] = useState<{ form?: string; list?: string[]; name?: string }>({})

  function fill(p: Product) {
    setLoaded(p)
    setName(p.name)
    setDescription(p.description)
    setStatus(p.status)
    setFeatured(p.featured)
    setSubscription(p.subscription)
    setImages(p.images)
    setCategoryIds(p.categoryIds)
    setOptions(p.options.map((o) => ({ name: o.name, values: o.values.join(', ') })))
    const act: Record<string, Row> = {}
    const ina: Record<string, Row> = {}
    for (const v of p.variants) {
      // Reordena as opções da variação na ordem das opções do produto, para a chave bater.
      const ordered: Combo = {}
      for (const o of p.options) if (v.options[o.name]) ordered[o.name] = v.options[o.name]!
      ;(v.active ? act : ina)[comboKey(ordered)] = rowFromVariant(v)
    }
    setRows(act)
    setInactive(ina)
  }

  useEffect(() => {
    listCategories()
      .then(setCategories)
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (!id) return
    let alive = true
    getProduct(id)
      .then((p) => alive && fill(p))
      .catch((err) => alive && setLoadError(err instanceof ApiError ? err.message : 'Não foi possível abrir o produto.'))
    return () => {
      alive = false
    }
  }, [id])

  const parsedOptions = useMemo(
    () =>
      options
        .map((o) => ({ name: o.name.trim(), values: splitValues(o.values) }))
        .filter((o) => o.name && o.values.length),
    [options],
  )
  const combos = useMemo(() => combinations(parsedOptions), [parsedOptions])
  const tooMany = combos.length > MAX_VARIANTS

  const rowFor = (c: Combo): Row => {
    const key = comboKey(c)
    return rows[key] ?? inactive[key] ?? { ...emptyRow(), price: Object.values(rows)[0]?.price ?? '' }
  }

  function setRow(c: Combo, patch: Partial<Row>) {
    const key = comboKey(c)
    setRows((all) => ({ ...all, [key]: { ...rowFor(c), ...patch } }))
    setSaved(false)
  }

  function touch() {
    setSaved(false)
  }

  // ---------- Fotos ----------

  async function addFiles(files: FileList | File[]) {
    setImageError('')
    const list = [...files].filter((f) => f.type.startsWith('image/'))
    const room = MAX_IMAGES - images.length - uploading
    if (list.length > room) setImageError(`Cabem até ${MAX_IMAGES} fotos por produto.`)
    for (const file of list.slice(0, Math.max(0, room))) {
      if (file.size > 8 * 1024 * 1024) {
        setImageError(`"${file.name}" passa de 8 MB.`)
        continue
      }
      setUploading((n) => n + 1)
      try {
        const img = await uploadImage(file)
        setImages((all) => [...all, { id: img.id, url: img.url, alt: '' }])
        touch()
      } catch (err) {
        setImageError(err instanceof ApiError ? err.message : `Não foi possível enviar "${file.name}".`)
      } finally {
        setUploading((n) => n - 1)
      }
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDrag(false)
    void addFiles(e.dataTransfer.files)
  }

  function moveImage(index: number, to: number) {
    setImages((all) => {
      const next = [...all]
      const [img] = next.splice(index, 1)
      next.splice(to, 0, img!)
      return next
    })
    touch()
  }

  // ---------- Categorias ----------

  async function addCategory() {
    const n = newCategory.trim()
    if (!n) return
    try {
      const c = await createCategory(n)
      setCategories((all) => [...all, c])
      setCategoryIds((ids) => [...ids, c.id])
      toast(`Categoria "${c.name}" criada`)
      setNewCategory('')
      touch()
    } catch (err) {
      setErrors({ form: err instanceof ApiError ? err.message : 'Não foi possível criar a categoria.' })
    }
  }

  // ---------- Salvar ----------

  function buildPayload(): ProductPayload | string[] {
    const problems: string[] = []
    if (name.trim().length < 2) problems.push('Informe o nome do produto.')
    if (tooMany) problems.push(`São ${combos.length} combinações; o máximo é ${MAX_VARIANTS}.`)
    const names = parsedOptions.map((o) => o.name.toLowerCase())
    if (new Set(names).size !== names.length) problems.push('Há opções com o mesmo nome.')

    const variants = combos.map((c) => {
      const r = rowFor(c)
      const label = comboLabel(c)
      const priceCents = parseBRL(r.price)
      const compareAtPriceCents = parseBRL(r.compareAt)
      if (priceCents == null || priceCents <= 0) problems.push(`Variação ${label}: informe o preço.`)
      else if (compareAtPriceCents != null && compareAtPriceCents <= priceCents)
        problems.push(`Variação ${label}: o preço "de" precisa ser maior que o preço de venda.`)
      const stock = Number(r.stock || 0)
      if (!r.id && (!Number.isInteger(stock) || stock < 0)) problems.push(`Variação ${label}: estoque inválido.`)
      return {
        ...(r.id && { id: r.id, active: true }),
        sku: r.sku.trim() || null,
        options: c,
        priceCents: priceCents ?? 0,
        compareAtPriceCents,
        weightGrams: r.weight ? Number(r.weight) : null,
        ...(!r.id && { stock }),
      }
    })
    if (problems.length) return problems

    return {
      name: name.trim(),
      description,
      status,
      featured,
      subscription,
      categoryIds,
      images: images.map((i) => ({ id: i.id, alt: i.alt })),
      options: parsedOptions,
      variants,
    }
  }

  function describeApiError(err: ApiError) {
    const list = Object.entries(err.fields).map(([path, msg]) => {
      const parts = path.split('.')
      if (parts[0] === 'variants' && parts[1] !== undefined) {
        const c = combos[Number(parts[1])]
        const what = fieldLabel[parts[2] ?? ''] ?? parts[2] ?? ''
        return `Variação ${c ? comboLabel(c) : Number(parts[1]) + 1}${what ? ` (${what})` : ''}: ${msg}`
      }
      return `${fieldLabel[parts[0] ?? ''] ?? path}: ${msg}`
    })
    setErrors({ form: err.message, list, name: err.fields.name })
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (saving) return
    const payload = buildPayload()
    if (Array.isArray(payload)) {
      setErrors({ form: 'Revise antes de salvar:', list: payload })
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    setSaving(true)
    setErrors({})
    try {
      const p = isNew ? await createProduct(payload) : await updateProduct(id, payload)
      fill(p)
      setSaved(true)
      toast(isNew ? 'Produto cadastrado' : 'Alterações salvas')
      if (isNew) navigate(`/produtos/${p.id}`, { replace: true, state: { saved: true } })
    } catch (err) {
      if (err instanceof ApiError) describeApiError(err)
      else setErrors({ form: 'Não foi possível salvar agora. Verifique sua conexão e tente de novo.' })
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } finally {
      setSaving(false)
    }
  }

  async function onArchive() {
    if (!id || !window.confirm('Arquivar este produto? Ele sai da loja, mas o histórico fica guardado.')) return
    try {
      await archiveProduct(id)
      toast('Produto arquivado')
      navigate('/produtos', { viewTransition: true })
    } catch (err) {
      setErrors({ form: err instanceof ApiError ? err.message : 'Não foi possível arquivar.' })
    }
  }

  if (loadError) {
    return (
      <section className="card empty reveal">
        <span className="empty-icon">
          <Icon name="alert" size={26} />
        </span>
        <h2>Produto não encontrado</h2>
        <p>{loadError}</p>
        <Link viewTransition to="/produtos" className="btn btn-ghost btn-sm">
          Voltar aos produtos
        </Link>
      </section>
    )
  }
  if (!isNew && !loaded) {
    return (
      <div className="loading-block">
        <span className="spinner" aria-label="Carregando" />
      </div>
    )
  }

  const hasOptions = parsedOptions.length > 0

  return (
    <form onSubmit={onSubmit} noValidate>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <Link viewTransition to="/produtos" className="link" style={{ fontSize: 14 }}>
            ← Produtos
          </Link>
          <h1>{isNew ? 'Novo produto' : loaded?.name}</h1>
        </div>
        <div className="page-head-actions">
          {saved && (
            <span className="form-ok" role="status">
              <Icon name="check" size={16} strokeWidth={2.6} /> Salvo
            </span>
          )}
          <button type="submit" className="btn btn-primary" disabled={saving || uploading > 0}>
            {saving ? 'Salvando…' : uploading ? 'Enviando fotos…' : 'Salvar produto'}
          </button>
        </div>
      </div>

      {errors.form && (
        <div className="form-alert reveal" role="alert" style={{ marginBottom: 18 }}>
          <Icon name="alert" size={18} />
          <div>
            {errors.form}
            {errors.list && errors.list.length > 0 && (
              <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontWeight: 500 }}>
                {errors.list.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <div className="edit-grid">
        <div>
          <section className="card reveal" style={stagger(1)}>
            <div className="form-stack">
              <div className="field" data-invalid={errors.name ? '' : undefined}>
                <label htmlFor={`${uid}-name`}>Nome</label>
                <div className="input">
                  <input
                    id={`${uid}-name`}
                    value={name}
                    maxLength={120}
                    placeholder="Ex.: Óculos de sol Aviador Clássico"
                    onChange={(e) => {
                      setName(e.target.value)
                      touch()
                    }}
                    autoFocus={isNew}
                  />
                </div>
                {errors.name && <span className="field-error">{errors.name}</span>}
              </div>
              <div className="field">
                <label htmlFor={`${uid}-desc`}>Descrição</label>
                <textarea
                  id={`${uid}-desc`}
                  className="textarea"
                  value={description}
                  maxLength={10_000}
                  placeholder="Material da armação, tipo de lente e proteção UV, medidas, o que vem na caixa…"
                  onChange={(e) => {
                    setDescription(e.target.value)
                    touch()
                  }}
                />
              </div>
            </div>
          </section>

          <section className="card reveal" style={stagger(2)}>
            <div className="card-head">
              <div>
                <h2>Fotos</h2>
                <p>A primeira é a capa. Até {MAX_IMAGES} fotos, de até 8 MB.</p>
              </div>
            </div>
            <div className="thumbs">
              {images.map((img, i) => (
                <div className="thumb" key={img.id}>
                  <img src={img.url} alt={img.alt || `Foto ${i + 1}`} />
                  {i === 0 && <span className="chip chip-solid">Capa</span>}
                  <div className="thumb-actions">
                    {i > 0 && (
                      <button type="button" aria-label="Usar como capa" title="Usar como capa" onClick={() => moveImage(i, 0)}>
                        ★
                      </button>
                    )}
                    {i > 0 && (
                      <button type="button" aria-label="Mover para a esquerda" title="Mover para a esquerda" onClick={() => moveImage(i, i - 1)}>
                        ‹
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Remover foto"
                      title="Remover"
                      onClick={() => {
                        setImages((all) => all.filter((x) => x.id !== img.id))
                        touch()
                      }}
                    >
                      ×
                    </button>
                  </div>
                </div>
              ))}
              {Array.from({ length: uploading }, (_, i) => (
                <div className="thumb" data-busy="" key={`up-${i}`}>
                  <span className="spinner" aria-label="Enviando foto" />
                </div>
              ))}
              {images.length + uploading < MAX_IMAGES && (
                <label
                  className="thumb-add"
                  data-drag={drag || undefined}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setDrag(true)
                  }}
                  onDragLeave={() => setDrag(false)}
                  onDrop={onDrop}
                >
                  <Icon name="plus" size={20} strokeWidth={2.2} />
                  Adicionar
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => {
                      if (e.target.files) void addFiles(e.target.files)
                      e.target.value = ''
                    }}
                  />
                </label>
              )}
            </div>
            {imageError && (
              <span className="field-error" style={{ display: 'block', marginTop: 10 }}>
                {imageError}
              </span>
            )}
          </section>

          <section className="card reveal" style={stagger(3)}>
            <div className="card-head">
              <div>
                <h2>Opções</h2>
                <p>Cor da armação, cor da lente, tamanho… Cada combinação vira uma variação com preço e estoque próprios.</p>
              </div>
            </div>
            <div className="form-stack">
              {options.map((o, i) => (
                <div className="option-row" key={i}>
                  <div className="input input-sm">
                    <input
                      aria-label={`Nome da opção ${i + 1}`}
                      placeholder="Ex.: Armação"
                      value={o.name}
                      maxLength={30}
                      onChange={(e) => {
                        setOptions((all) => all.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))
                        touch()
                      }}
                    />
                  </div>
                  <div className="field" style={{ gap: 4 }}>
                    <div className="input input-sm">
                      <input
                        aria-label={`Valores da opção ${i + 1}`}
                        placeholder="Separe por vírgula: Dourado, Prata, Preto"
                        value={o.values}
                        onChange={(e) => {
                          setOptions((all) => all.map((x, j) => (j === i ? { ...x, values: e.target.value } : x)))
                          touch()
                        }}
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm btn-danger-ghost"
                    onClick={() => {
                      setOptions((all) => all.filter((_, j) => j !== i))
                      touch()
                    }}
                  >
                    Remover
                  </button>
                </div>
              ))}
              {options.length < MAX_OPTIONS && (
                <div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setOptions((all) => [...all, { name: '', values: '' }])}
                  >
                    <Icon name="plus" size={15} strokeWidth={2.2} /> {options.length ? 'Outra opção' : 'Adicionar opção'}
                  </button>
                </div>
              )}
            </div>
          </section>

          <section className="card reveal" style={stagger(4)}>
            <div className="card-head" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <h2>{hasOptions ? `Variações (${combos.length})` : 'Preço e estoque'}</h2>
                <p>
                  {isNew
                    ? 'O estoque informado aqui é o saldo inicial.'
                    : 'Para mudar o saldo de uma variação que já existe, use a tela de Estoque.'}
                </p>
              </div>
              {hasOptions && !tooMany && (
                <div className="inline-add" style={{ minWidth: 260 }}>
                  <div className="input input-sm">
                    <span className="prefix">R$</span>
                    <input
                      aria-label="Preço para todas as variações"
                      placeholder="Preço para todas"
                      inputMode="decimal"
                      value={bulkPrice}
                      onChange={(e) => setBulkPrice(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={parseBRL(bulkPrice) == null}
                    onClick={() => {
                      for (const c of combos) setRow(c, { price: bulkPrice })
                      setBulkPrice('')
                    }}
                  >
                    Aplicar
                  </button>
                </div>
              )}
            </div>
            {tooMany ? (
              <p className="field-error">
                São {combos.length} combinações; o máximo é {MAX_VARIANTS}. Diminua os valores das opções.
              </p>
            ) : (
              <div className="table-wrap">
                <table className="table variants-table">
                  <thead>
                    <tr>
                      {hasOptions && <th>Variação</th>}
                      <th>Preço</th>
                      <th>Preço "de"</th>
                      <th>SKU</th>
                      <th>Peso (g)</th>
                      <th className="right">Estoque</th>
                    </tr>
                  </thead>
                  <tbody>
                    {combos.map((c) => {
                      const r = rowFor(c)
                      const key = comboKey(c)
                      return (
                        <tr key={key}>
                          {hasOptions && (
                            <td className="variant-name">
                              {comboLabel(c)}
                              {!rows[key] && inactive[key] && (
                                <small className="muted" style={{ display: 'block', fontWeight: 500 }}>
                                  reativada
                                </small>
                              )}
                            </td>
                          )}
                          <td>
                            <div className="input input-sm">
                              <span className="prefix">R$</span>
                              <input
                                aria-label={`Preço de ${comboLabel(c)}`}
                                inputMode="decimal"
                                placeholder="0,00"
                                value={r.price}
                                onChange={(e) => setRow(c, { price: e.target.value })}
                              />
                            </div>
                          </td>
                          <td>
                            <div className="input input-sm">
                              <span className="prefix">R$</span>
                              <input
                                aria-label={`Preço "de" de ${comboLabel(c)}`}
                                inputMode="decimal"
                                placeholder="opcional"
                                value={r.compareAt}
                                onChange={(e) => setRow(c, { compareAt: e.target.value })}
                              />
                            </div>
                          </td>
                          <td>
                            <div className="input input-sm">
                              <input
                                aria-label={`SKU de ${comboLabel(c)}`}
                                placeholder="opcional"
                                maxLength={60}
                                value={r.sku}
                                onChange={(e) => setRow(c, { sku: e.target.value })}
                              />
                            </div>
                          </td>
                          <td>
                            <div className="input input-sm narrow">
                              <input
                                aria-label={`Peso em gramas de ${comboLabel(c)}`}
                                inputMode="numeric"
                                placeholder="—"
                                value={r.weight}
                                onChange={(e) => setRow(c, { weight: e.target.value.replace(/\D/g, '') })}
                              />
                            </div>
                          </td>
                          <td className="right stock-cell">
                            {r.id ? (
                              <span className="num" style={{ fontWeight: 650 }}>
                                {r.current}
                              </span>
                            ) : (
                              <div className="input input-sm narrow">
                                <input
                                  aria-label={`Estoque inicial de ${comboLabel(c)}`}
                                  inputMode="numeric"
                                  value={r.stock}
                                  onChange={(e) => setRow(c, { stock: e.target.value.replace(/\D/g, '') })}
                                />
                              </div>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <div>
          <section className="card reveal" style={stagger(2)}>
            <div className="card-head">
              <h2>Situação</h2>
            </div>
            <div className="form-stack">
              <Segmented<ProductStatus>
                label="Situação do produto"
                options={[
                  { value: 'active', label: statusLabel.active },
                  { value: 'draft', label: statusLabel.draft },
                ]}
                value={status}
                onChange={(s) => {
                  setStatus(s)
                  touch()
                }}
              />
              <span className="field-hint">
                {status === 'active'
                  ? 'Aparece na loja e pode ser comprado.'
                  : status === 'draft'
                    ? 'Só você vê. Bom para ir montando antes de publicar.'
                    : 'Fora da loja. Escolha "À venda" ou "Rascunho" para trazer de volta.'}
              </span>
              <label className="check">
                <input
                  type="checkbox"
                  checked={featured}
                  onChange={(e) => {
                    setFeatured(e.target.checked)
                    touch()
                  }}
                />
                <span className="check-box" aria-hidden="true">
                  <Icon name="check" size={14} strokeWidth={2.6} />
                </span>
                Destaque na página inicial da loja
              </label>
            </div>
          </section>

          <section className="card reveal" style={stagger(3)}>
            <div className="card-head">
              <h2>Forma de venda</h2>
            </div>
            <div className="form-stack">
              <Segmented<'single' | 'subscription'>
                label="Forma de venda"
                options={[
                  { value: 'single', label: 'Compra avulsa' },
                  { value: 'subscription', label: 'Assinatura mensal' },
                ]}
                value={subscription ? 'subscription' : 'single'}
                onChange={(v) => {
                  setSubscription(v === 'subscription')
                  touch()
                }}
              />
              <span className="field-hint">
                {subscription
                  ? 'O preço da variação vira a mensalidade, com o frete somado. O cliente assina pela página do produto, paga no cartão todo mês e pode cancelar quando quiser. Cada mês pago vira um pedido para enviar.'
                  : 'O cliente coloca na sacola e paga uma vez, no Pix ou no cartão.'}
              </span>
            </div>
          </section>

          <section className="card reveal" style={stagger(3)}>
            <div className="card-head">
              <h2>Categorias</h2>
            </div>
            <div className="form-stack">
              {categories.length > 0 ? (
                <div className="toggle-chips">
                  {categories.map((c) => {
                    const on = categoryIds.includes(c.id)
                    return (
                      <button
                        key={c.id}
                        type="button"
                        className="toggle-chip"
                        aria-pressed={on}
                        onClick={() => {
                          setCategoryIds((ids) => (on ? ids.filter((x) => x !== c.id) : [...ids, c.id]))
                          touch()
                        }}
                      >
                        {c.name}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <span className="field-hint">Nenhuma categoria ainda. Crie a primeira abaixo.</span>
              )}
              <div className="inline-add">
                <div className="input input-sm">
                  <input
                    aria-label="Nova categoria"
                    placeholder="Nova categoria"
                    maxLength={60}
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        void addCategory()
                      }
                    }}
                  />
                </div>
                <button type="button" className="btn btn-ghost btn-sm" disabled={!newCategory.trim()} onClick={addCategory}>
                  Criar
                </button>
              </div>
            </div>
          </section>

          {!isNew && status !== 'archived' && (
            <section className="card reveal" style={stagger(4)}>
              <div className="card-head">
                <div>
                  <h2>Arquivar</h2>
                  <p>Tira o produto da loja sem apagar o histórico de pedidos e estoque.</p>
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={onArchive}>
                Arquivar produto
              </button>
            </section>
          )}
        </div>
      </div>
    </form>
  )
}
