import { storeHost } from '@opta/shared'
import { type FormEvent, type InputHTMLAttributes, useEffect, useId, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Icon } from '../components/Icon.tsx'
import { Segmented } from '../components/Segmented.tsx'
import { ApiError } from '../lib/api.ts'
import { initials, reloadSession, type Role, useSession } from '../lib/auth.ts'
import { stagger } from '../lib/motion.ts'
import {
  addMember,
  changeRole,
  digits,
  getStore,
  listMembers,
  lookupZip,
  maskDocument,
  maskPhone,
  maskZip,
  type Member,
  removeMember,
  roleInfo,
  saveStore,
  type StoreInfo,
  type StoreUpdate,
  tempPassword,
} from '../lib/settings.ts'
import { toast } from '../lib/toast.ts'
import { useLoad } from '../lib/useLoad.ts'
import { useSheet } from '../lib/useSheet.ts'

type Tab = 'loja' | 'equipe' | 'pagamentos'

const tabs: { value: Tab; label: string }[] = [
  { value: 'loja', label: 'Dados da loja' },
  { value: 'equipe', label: 'Equipe' },
  { value: 'pagamentos', label: 'Pagamentos' },
]

/** Configurações (só o dono): dados da loja, equipe e pagamentos. A aba fica na URL (`?aba=`). */
export function Settings() {
  const session = useSession()
  const [params, setParams] = useSearchParams()
  const tab = tabs.find((t) => t.value === params.get('aba'))?.value ?? 'loja'

  if (!session) return null

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <h1>Configurações</h1>
          <p>Os dados de {session.store.name}, quem acessa o painel e como a loja recebe.</p>
        </div>
      </div>
      {session.role !== 'owner' ? (
        <section className="card empty reveal" style={stagger(1)}>
          <span className="empty-icon">
            <Icon name="lock" size={26} />
          </span>
          <h2>Só o dono da loja mexe aqui</h2>
          <p>Se algum dado da loja precisa mudar, peça a quem é dono(a).</p>
        </section>
      ) : (
        <>
          <div className="settings-tabs reveal" style={stagger(1)}>
            <Segmented
              label="Seções das configurações"
              role="tablist"
              options={tabs}
              value={tab}
              onChange={(v) => setParams(v === 'loja' ? {} : { aba: v }, { replace: true })}
              scroll
            />
          </div>
          {tab === 'loja' && <StoreTab />}
          {tab === 'equipe' && <TeamTab me={session.user.id} />}
          {tab === 'pagamentos' && <PaymentsTab />}
        </>
      )}
    </>
  )
}

// ---------- Dados da loja ----------

type Draft = {
  name: string
  legalName: string
  document: string
  email: string
  phone: string
  whatsapp: string
  zip: string
  street: string
  number: string
  complement: string
  district: string
  city: string
  state: string
}

const addressKeys = ['zip', 'street', 'number', 'complement', 'district', 'city', 'state'] as const

function toDraft(s: StoreInfo): Draft {
  return {
    name: s.name,
    legalName: s.legalName ?? '',
    document: maskDocument(s.document ?? ''),
    email: s.email ?? '',
    phone: maskPhone(s.phone ?? ''),
    whatsapp: maskPhone(s.whatsapp ?? ''),
    zip: maskZip(s.address?.zip ?? ''),
    street: s.address?.street ?? '',
    number: s.address?.number ?? '',
    complement: s.address?.complement ?? '',
    district: s.address?.district ?? '',
    city: s.address?.city ?? '',
    state: s.address?.state ?? '',
  }
}

const same = (a: Draft, b: Draft) => (Object.keys(a) as (keyof Draft)[]).every((k) => a[k].trim() === b[k].trim())

/** Conferência antes de enviar (a API confere de novo); as chaves seguem as da API. */
function validate(d: Draft): Record<string, string> {
  const e: Record<string, string> = {}
  if (d.name.trim().length < 2) e.name = 'Informe o nome da loja.'
  const doc = digits(d.document)
  if (doc && doc.length !== 11 && doc.length !== 14) e.document = 'CPF tem 11 dígitos e CNPJ, 14.'
  if (d.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim())) e.email = 'E-mail inválido.'
  for (const k of ['phone', 'whatsapp'] as const) {
    const n = digits(d[k]).length
    if (n && n < 10) e[k] = 'Use DDD e número.'
  }
  if (addressKeys.some((k) => d[k].trim())) {
    if (digits(d.zip).length !== 8) e['address.zip'] = 'CEP deve ter 8 dígitos.'
    if (!d.street.trim()) e['address.street'] = 'Informe a rua.'
    if (!d.number.trim()) e['address.number'] = 'Informe o número (ou s/n).'
    if (!d.district.trim()) e['address.district'] = 'Informe o bairro.'
    if (!d.city.trim()) e['address.city'] = 'Informe a cidade.'
    if (!/^[A-Za-z]{2}$/.test(d.state.trim())) e['address.state'] = 'Sigla do estado.'
  }
  return e
}

function toBody(d: Draft): StoreUpdate {
  const hasAddress = addressKeys.some((k) => d[k].trim())
  return {
    name: d.name.trim(),
    legalName: d.legalName.trim(),
    document: digits(d.document),
    email: d.email.trim(),
    phone: digits(d.phone),
    whatsapp: digits(d.whatsapp),
    address: hasAddress
      ? {
          zip: digits(d.zip),
          street: d.street.trim(),
          number: d.number.trim(),
          complement: d.complement.trim() || undefined,
          district: d.district.trim(),
          city: d.city.trim(),
          state: d.state.trim().toUpperCase(),
        }
      : null,
  }
}

function StoreTab() {
  const id = useId()
  const { data: store, error: loadError, set: setStore } = useLoad('store', getStore, 'Não foi possível carregar os dados da loja.')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [zipState, setZipState] = useState<'idle' | 'looking' | 'missing'>('idle')
  const lastZip = useRef('')

  // O rascunho nasce dos dados carregados (e renasce depois de salvar).
  const base = store ? toDraft(store) : null
  const d = draft ?? base
  const changed = !!base && !!d && !same(base, d)

  useEffect(() => {
    if (!changed) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [changed])

  // CEP novo e completo: preenche rua, bairro, cidade e UF (o número fica com o lojista).
  // O CEP já salvo não é consultado, para não trocar o que o lojista escreveu.
  const zip = draft ? digits(draft.zip) : ''
  const savedZip = digits(store?.address?.zip ?? '')
  useEffect(() => {
    if (zip.length !== 8 || zip === savedZip || zip === lastZip.current) return
    lastZip.current = zip
    let alive = true
    setZipState('looking')
    void lookupZip(zip).then((found) => {
      if (!alive) return
      setZipState(found ? 'idle' : 'missing')
      if (!found) return
      setDraft((x) => (x ? { ...x, ...found } : x))
      setErrors((e) => ({ ...e, 'address.street': '', 'address.district': '', 'address.city': '', 'address.state': '' }))
    })
    return () => {
      alive = false
    }
  }, [zip, savedZip])

  if (loadError) {
    return (
      <div className="form-alert" role="alert">
        <Icon name="alert" size={18} />
        {loadError}
      </div>
    )
  }
  if (!store || !d) {
    return (
      <div className="loading-block">
        <span className="spinner" aria-label="Carregando" />
      </div>
    )
  }

  const set = (k: keyof Draft, v: string) => {
    if (k === 'zip' && digits(v) !== lastZip.current) {
      lastZip.current = ''
      setZipState('idle')
    }
    setDraft({ ...d, [k]: v })
    const key = (addressKeys as readonly string[]).includes(k) ? `address.${k}` : k
    if (errors[key]) setErrors((e) => ({ ...e, [key]: '' }))
  }

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault()
    if (!d) return
    const e = validate(d)
    setErrors(e)
    setFormError('')
    if (Object.values(e).some(Boolean)) return
    setSaving(true)
    try {
      const saved = await saveStore(toBody(d))
      setStore(saved)
      setDraft(null)
      lastZip.current = digits(saved.address?.zip ?? '')
      if (saved.name !== store?.name) await reloadSession().catch(() => {})
      toast('Dados da loja salvos')
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields)
        setFormError(Object.keys(err.fields).length ? 'Confira os campos marcados.' : err.message)
      } else setFormError('Não foi possível salvar agora. Tente de novo.')
    } finally {
      setSaving(false)
    }
  }

  const invalid = (key: string) => ({ 'data-invalid': errors[key] ? '' : undefined })
  const err = (key: string) => errors[key] && <span className="field-error">{errors[key]}</span>
  const input = (
    k: keyof Draft,
    label: string,
    opts: { key?: string; hint?: string; icon?: Parameters<typeof Icon>[0]['name']; mask?: (v: string) => string } & Omit<
      InputHTMLAttributes<HTMLInputElement>,
      'value' | 'onChange'
    > = {},
  ) => {
    const { key = k, hint, icon, mask, ...rest } = opts
    return (
      <div className="field" {...invalid(key)}>
        <label htmlFor={`${id}-${k}`}>{label}</label>
        <div className="input input-sm">
          {icon && <Icon name={icon} size={17} />}
          <input
            id={`${id}-${k}`}
            value={d[k]}
            aria-invalid={!!errors[key]}
            onChange={(e) => set(k, mask ? mask(e.target.value) : e.target.value)}
            {...rest}
          />
        </div>
        {err(key) || (hint && <span className="field-hint">{hint}</span>)}
      </div>
    )
  }

  return (
    <form className="settings-form" onSubmit={onSubmit} noValidate>
      {formError && (
        <div className="form-alert" role="alert">
          <Icon name="alert" size={18} />
          {formError}
        </div>
      )}
      <div className="settings-grid">
        <section className="card reveal" style={stagger(2)}>
          <div className="card-head">
            <div>
              <h2>Loja</h2>
              <p>O nome aparece no topo da loja virtual e nos pedidos.</p>
            </div>
          </div>
          <div className="form-stack">
            {input('name', 'Nome da loja', { maxLength: 80, icon: 'store' })}
            {input('legalName', 'Razão social', { maxLength: 120, hint: 'Opcional. Para notas e cobranças.' })}
            {input('document', 'CNPJ ou CPF', { inputMode: 'numeric', mask: maskDocument, placeholder: '00.000.000/0000-00' })}
            <div className="settings-address-link">
              <span>
                <small>Endereço na internet</small>
                <strong>{storeHost(store.slug)}</strong>
              </span>
              <Link viewTransition to="/aparencia?etapa=endereco" className="btn btn-ghost btn-sm">
                Trocar
              </Link>
            </div>
          </div>
        </section>

        <section className="card reveal" style={stagger(3)}>
          <div className="card-head">
            <div>
              <h2>Contato</h2>
              <p>O e-mail e o WhatsApp aparecem no rodapé da loja e na página de cada produto.</p>
            </div>
          </div>
          <div className="form-stack">
            {input('whatsapp', 'WhatsApp', {
              inputMode: 'tel',
              icon: 'phone',
              mask: maskPhone,
              placeholder: '(11) 99999-9999',
              hint: 'Os clientes tiram dúvidas por ele. Deixe vazio para esconder o botão.',
            })}
            {input('email', 'E-mail de contato', { type: 'email', inputMode: 'email', icon: 'mail', maxLength: 120 })}
            {input('phone', 'Telefone', { inputMode: 'tel', mask: maskPhone, placeholder: '(11) 3333-4444', hint: 'Opcional. Não aparece na loja.' })}
          </div>
        </section>

        <section className="card settings-wide reveal" style={stagger(4)}>
          <div className="card-head">
            <div>
              <h2>Endereço</h2>
              <p>De onde saem as encomendas: é a origem do cálculo de frete. Não aparece na loja.</p>
            </div>
          </div>
          <div className="form-stack">
            <div className="settings-row settings-row-zip">
              {input('zip', 'CEP', {
                key: 'address.zip',
                inputMode: 'numeric',
                mask: maskZip,
                placeholder: '00000-000',
                hint: zipState === 'looking' ? 'Buscando o endereço…' : zipState === 'missing' ? 'CEP não encontrado. Preencha à mão.' : 'Rua, bairro e cidade vêm sozinhos.',
              })}
              {input('street', 'Rua', { key: 'address.street', maxLength: 200, autoComplete: 'address-line1' })}
            </div>
            <div className="settings-row settings-row-3">
              {input('number', 'Número', { key: 'address.number', maxLength: 20 })}
              {input('complement', 'Complemento', { key: 'address.complement', maxLength: 100, placeholder: 'Sala, loja, bloco' })}
              {input('district', 'Bairro', { key: 'address.district', maxLength: 100 })}
            </div>
            <div className="settings-row settings-row-city">
              {input('city', 'Cidade', { key: 'address.city', maxLength: 100, autoComplete: 'address-level2' })}
              {input('state', 'UF', {
                key: 'address.state',
                maxLength: 2,
                autoComplete: 'address-level1',
                mask: (v) => v.replace(/[^a-zA-Z]/g, '').toUpperCase(),
              })}
            </div>
          </div>
        </section>
      </div>

      <div className="settings-bar" data-changed={changed || undefined}>
        <span className="muted">{changed ? 'Há alterações não salvas.' : 'Tudo salvo.'}</span>
        {changed && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={saving}
            onClick={() => {
              setDraft(null)
              setErrors({})
              setFormError('')
              lastZip.current = digits(store.address?.zip ?? '')
            }}
          >
            Desfazer
          </button>
        )}
        <button type="submit" className="btn btn-primary btn-sm" disabled={saving || !changed}>
          {saving ? 'Salvando…' : 'Salvar alterações'}
        </button>
      </div>
    </form>
  )
}

// ---------- Equipe ----------

const roleOptions = (Object.keys(roleInfo) as Role[]).map((value) => ({ value, label: roleInfo[value].label }))
const since = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })

function TeamTab({ me }: { me: string }) {
  const { data: members, error, set } = useLoad('members', listMembers, 'Não foi possível carregar a equipe.')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<Member | null>(null)

  if (error) {
    return (
      <div className="form-alert" role="alert">
        <Icon name="alert" size={18} />
        {error}
      </div>
    )
  }
  if (!members) {
    return (
      <div className="loading-block">
        <span className="spinner" aria-label="Carregando" />
      </div>
    )
  }

  return (
    <section className="card reveal" style={stagger(2)}>
      <div className="card-head">
        <div>
          <h2>Quem acessa o painel</h2>
          <p>
            {members.length === 1
              ? 'Só você, por enquanto. Cada pessoa da equipe entra com o próprio e-mail e senha.'
              : `${members.length} pessoas, cada uma com o próprio e-mail e senha.`}
          </p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setAdding(true)}>
          <Icon name="plus" size={16} /> Adicionar pessoa
        </button>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Pessoa</th>
              <th>Acesso</th>
              <th>Na equipe desde</th>
              <th className="right">
                <span className="sr-only">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {members.map((m, i) => (
              <tr key={m.userId} style={stagger(i)}>
                <td>
                  <span className="person">
                    <span className="avatar">{initials(m.name)}</span>
                    <span>
                      <strong>
                        {m.name} {m.userId === me && <span className="chip chip-soft">Você</span>}
                      </strong>
                      <small>{m.email}</small>
                    </span>
                  </span>
                </td>
                <td>
                  <span className={m.role === 'owner' ? 'chip chip-outline' : 'chip chip-soft'}>{roleInfo[m.role].label}</span>
                </td>
                <td className="muted">{since.format(new Date(m.since))}</td>
                <td className="right">
                  {m.userId !== me && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(m)}>
                      Alterar
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="notice settings-roles">
        <Icon name="users" size={18} />
        <span>
          <strong>Dono(a):</strong> {roleInfo.owner.hint}
          <br />
          <strong>Equipe:</strong> {roleInfo.staff.hint}
        </span>
      </div>

      {adding && (
        <AddMemberSheet
          onClose={() => setAdding(false)}
          onAdded={(m) => set([...members, { ...m, since: new Date().toISOString() }])}
        />
      )}
      {editing && (
        <MemberSheet
          member={editing}
          onClose={() => setEditing(null)}
          onChanged={(role) => set(members.map((x) => (x.userId === editing.userId ? { ...x, role } : x)))}
          onRemoved={() => set(members.filter((x) => x.userId !== editing.userId))}
        />
      )}
    </section>
  )
}

function AddMemberSheet({ onClose, onAdded }: { onClose: () => void; onAdded: (m: Omit<Member, 'since'>) => void }) {
  const id = useId()
  const sheet = useSheet(onClose)
  const [f, setF] = useState({ name: '', email: '', role: 'staff' as Role, password: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState<{ name: string; email: string; password: string | null } | null>(null)
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => {
    setF((x) => ({ ...x, [k]: v }))
    setErrors((e) => ({ ...e, [k]: '' }))
  }

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault()
    const e: Record<string, string> = {}
    if (f.name.trim().length < 2) e.name = 'Informe o nome.'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = 'E-mail inválido.'
    if (f.password && f.password.length < 8) e.password = 'Pelo menos 8 caracteres.'
    setErrors(e)
    setError('')
    if (Object.keys(e).length) return
    setSaving(true)
    try {
      const res = await addMember({ name: f.name.trim(), email: f.email.trim(), role: f.role, password: f.password || undefined })
      onAdded(res)
      toast(`${res.name} entrou na equipe`)
      setDone({ name: res.name, email: res.email, password: res.created ? f.password : null })
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields)
        setError(err.fields.password ? 'Esse e-mail ainda não tem conta no Opta: defina uma senha provisória.' : err.message)
      } else setError('Não foi possível adicionar agora.')
    } finally {
      setSaving(false)
    }
  }

  const access = done
    ? `Painel: ${location.origin}\nE-mail: ${done.email}${done.password ? `\nSenha provisória: ${done.password}` : ''}`
    : ''

  return (
    <dialog ref={sheet.ref} className="sheet" aria-labelledby={`${id}-title`} {...sheet.props}>
      <form method="dialog" className="sheet-close">
        <button type="submit" className="icon-btn" aria-label="Fechar">
          ×
        </button>
      </form>
      <header className="sheet-head">
        <span className="kpi-label">Equipe</span>
        <h2 id={`${id}-title`}>{done ? `${done.name} já pode entrar` : 'Adicionar pessoa'}</h2>
        <p className="muted">
          {done
            ? 'Passe estes dados para a pessoa. A senha não aparece de novo depois que você fechar.'
            : 'Ela entra no painel com o próprio e-mail e só vê o que o acesso permite.'}
        </p>
      </header>

      {done ? (
        <div className="form-stack">
          <pre className="settings-access">{access}</pre>
          {!done.password && (
            <p className="field-hint">Esse e-mail já tinha conta no Opta: a pessoa entra com a senha que já usa.</p>
          )}
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                void navigator.clipboard.writeText(access).then(() => toast('Dados de acesso copiados'))
              }}
            >
              <Icon name="copy" size={16} /> Copiar
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => sheet.close()}>
              Concluir
            </button>
          </div>
        </div>
      ) : (
        <form className="form-stack" onSubmit={onSubmit} noValidate>
          {error && (
            <div className="form-alert" role="alert">
              <Icon name="alert" size={18} />
              {error}
            </div>
          )}
          <div className="field" data-invalid={errors.name ? '' : undefined}>
            <label htmlFor={`${id}-name`}>Nome</label>
            <div className="input input-sm">
              <input id={`${id}-name`} value={f.name} maxLength={80} autoFocus onChange={(e) => set('name', e.target.value)} />
            </div>
            {errors.name && <span className="field-error">{errors.name}</span>}
          </div>
          <div className="field" data-invalid={errors.email ? '' : undefined}>
            <label htmlFor={`${id}-email`}>E-mail</label>
            <div className="input input-sm">
              <input id={`${id}-email`} type="email" inputMode="email" value={f.email} onChange={(e) => set('email', e.target.value)} />
            </div>
            {errors.email && <span className="field-error">{errors.email}</span>}
          </div>
          <div className="field">
            <span className="field-label">Acesso</span>
            <Segmented label="Acesso" options={roleOptions} value={f.role} onChange={(v) => set('role', v)} />
            <span className="field-hint">{roleInfo[f.role].hint}</span>
          </div>
          <div className="field" data-invalid={errors.password ? '' : undefined}>
            <label htmlFor={`${id}-password`}>Senha provisória</label>
            <div className="input input-sm">
              <input
                id={`${id}-password`}
                value={f.password}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => set('password', e.target.value)}
              />
              <button type="button" className="link settings-gen" onClick={() => set('password', tempPassword())}>
                Gerar
              </button>
            </div>
            {errors.password ? (
              <span className="field-error">{errors.password}</span>
            ) : (
              <span className="field-hint">Para quem ainda não tem conta no Opta. A pessoa troca depois em Minha conta.</span>
            )}
          </div>
          <div className="form-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? 'Adicionando…' : 'Adicionar à equipe'}
            </button>
          </div>
        </form>
      )}
    </dialog>
  )
}

function MemberSheet({
  member,
  onClose,
  onChanged,
  onRemoved,
}: {
  member: Member
  onClose: () => void
  onChanged: (role: Role) => void
  onRemoved: () => void
}) {
  const id = useId()
  const sheet = useSheet(onClose)
  const [role, setRole] = useState<Role>(member.role)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function onSave() {
    setBusy(true)
    setError('')
    try {
      await changeRole(member.userId, role)
      onChanged(role)
      toast(`Acesso de ${member.name} alterado`)
      sheet.close()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar agora.')
      setBusy(false)
    }
  }

  async function onRemove() {
    if (!confirm(`Tirar ${member.name} da equipe? A pessoa sai do painel na hora.`)) return
    setBusy(true)
    setError('')
    try {
      await removeMember(member.userId)
      onRemoved()
      toast(`${member.name} saiu da equipe`)
      sheet.close()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível remover agora.')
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
        <span className="kpi-label">Equipe</span>
        <h2 id={`${id}-title`}>{member.name}</h2>
        <p className="muted">{member.email}</p>
      </header>
      <div className="form-stack">
        {error && (
          <div className="form-alert" role="alert">
            <Icon name="alert" size={18} />
            {error}
          </div>
        )}
        <div className="field">
          <span className="field-label">Acesso</span>
          <Segmented label="Acesso" options={roleOptions} value={role} onChange={setRole} />
          <span className="field-hint">{roleInfo[role].hint}</span>
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void onRemove()}>
            Tirar da equipe
          </button>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || role === member.role} onClick={() => void onSave()}>
            Salvar
          </button>
        </div>
      </div>
    </dialog>
  )
}

// ---------- Pagamentos ----------

function PaymentsTab() {
  return (
    <section className="card empty reveal" style={stagger(2)}>
      <span className="empty-icon">
        <Icon name="card" size={26} />
      </span>
      <h2>Receber pelo site</h2>
      <p>
        Pix, cartão e boleto direto na loja virtual estão em preparação. Enquanto isso, o botão de finalizar a compra fica
        desligado e os clientes falam com a loja pelo WhatsApp cadastrado em Dados da loja.
      </p>
      <Link viewTransition to="/configuracoes" className="btn btn-ghost btn-sm">
        Conferir o WhatsApp
      </Link>
    </section>
  )
}
