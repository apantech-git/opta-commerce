import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Icon } from '../components/Icon.tsx'
import { Segmented } from '../components/Segmented.tsx'
import { ApiError } from '../lib/api.ts'
import { parseBRL } from '../lib/money.ts'
import { stagger } from '../lib/motion.ts'
import {
  activatePayments,
  approveSandbox,
  type CompanyType,
  companyTypes,
  digits,
  getPayments,
  lookupZip,
  maskDocument,
  maskPhone,
  maskZip,
  type MissingField,
  type PaymentsInfo,
  refreshPayments,
  saveStore,
  type StepStatus,
  stepLabel,
} from '../lib/settings.ts'
import { toast } from '../lib/toast.ts'
import { useLoad } from '../lib/useLoad.ts'

const steps: { key: keyof NonNullable<PaymentsInfo['account']>['status']; label: string }[] = [
  { key: 'commercialInfo', label: 'Dados da empresa' },
  { key: 'documentation', label: 'Documentos' },
  { key: 'bankAccountInfo', label: 'Conta bancária para saque' },
  { key: 'general', label: 'Aprovação final' },
]

const chip: Record<StepStatus, string> = {
  APPROVED: 'chip chip-solid',
  AWAITING_APPROVAL: 'chip chip-soft',
  PENDING: 'chip chip-dashed',
  REJECTED: 'chip chip-outline',
}

/** Limite do campo de nascimento (calculado ao abrir o painel, fora da renderização). */
const TODAY = new Date().toISOString().slice(0, 10)

const when = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Configurações → Pagamentos: conta de recebimento da loja no Asaas. */
export function PaymentsTab() {
  const { data, error, set } = useLoad('payments', getPayments, 'Não foi possível carregar os pagamentos.')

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
  if (!data.available) {
    return (
      <section className="card empty reveal" style={stagger(2)}>
        <span className="empty-icon">
          <Icon name="card" size={26} />
        </span>
        <h2>Pagamentos ainda não liberados</h2>
        <p>A Opta está terminando de configurar o recebimento pelo site. Assim que estiver pronto, a ativação aparece aqui.</p>
      </section>
    )
  }
  return data.account ? <AccountCard info={data} onChange={set} /> : <ActivateCard info={data} onChange={set} />
}

function ActivateCard({ info, onChange }: { info: PaymentsInfo; onChange: (p: PaymentsInfo) => void }) {
  const id = useId()
  const isCompany = info.documentType === 'cnpj'
  const [income, setIncome] = useState('')
  const [companyType, setCompanyType] = useState<CompanyType | ''>('')
  const [birthDate, setBirthDate] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const blocked = info.missing.length > 0

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault()
    const cents = parseBRL(income)
    const e: Record<string, string> = {}
    if (!cents || cents < 100) e.incomeCents = 'Informe um valor aproximado.'
    if (isCompany && !companyType) e.companyType = 'Escolha o tipo de empresa.'
    if (!isCompany && !birthDate) e.birthDate = 'Informe a data de nascimento.'
    setErrors(e)
    setError('')
    if (Object.keys(e).length) return
    setSaving(true)
    try {
      const res = await activatePayments({
        incomeCents: cents!,
        companyType: isCompany ? (companyType as CompanyType) : undefined,
        birthDate: isCompany ? undefined : birthDate,
      })
      onChange(res)
      toast('Conta de recebimento criada')
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields)
        setError(err.message)
      } else setError('Não foi possível ativar agora. Tente de novo.')
      setSaving(false)
    }
  }

  return (
    <div className="settings-grid">
      <section className="card reveal" style={stagger(2)}>
        <div className="card-head">
          <div>
            <h2>Receber pelo site</h2>
            <p>Pix e cartão direto na loja virtual.</p>
          </div>
        </div>
        <ol className="pay-steps">
          <li data-done={!blocked || undefined}>
            <strong>Dados da loja completos</strong>
            {blocked ? (
              <span>Falta: {info.missing.join(', ')}. Preencha ao lado.</span>
            ) : (
              <span>CNPJ ou CPF, contato e endereço já estão em Dados da loja.</span>
            )}
          </li>
          <li>
            <strong>Abrir a conta de recebimento</strong>
            <span>Uma conta no Asaas em nome da loja. As vendas caem nela e você saca para o seu banco.</span>
          </li>
          <li>
            <strong>Enviar os documentos</strong>
            <span>O Asaas manda um e-mail com o link para criar a senha e enviar os documentos.</span>
          </li>
          <li>
            <strong>Começar a vender</strong>
            <span>Com a conta aprovada, o botão de finalizar a compra é ligado na loja.</span>
          </li>
        </ol>
        <FeeNote />
      </section>

      {blocked ? (
        <MissingDataCard fields={info.missingFields} onSaved={() => void getPayments().then(onChange)} />
      ) : (
      <section className="card reveal" style={stagger(3)}>
        <div className="card-head">
          <div>
            <h2>Abrir a conta</h2>
            <p>O resto dos dados vem de Dados da loja.</p>
          </div>
        </div>
        <form className="form-stack" onSubmit={onSubmit} noValidate>
          {error && (
            <div className="form-alert" role="alert">
              <Icon name="alert" size={18} />
              {error}
            </div>
          )}
          <div className="field" data-invalid={errors.incomeCents ? '' : undefined}>
            <label htmlFor={`${id}-income`}>{isCompany ? 'Faturamento mensal' : 'Renda mensal'}</label>
            <div className="input input-sm">
              <span className="prefix">R$</span>
              <input
                id={`${id}-income`}
                inputMode="decimal"
                placeholder="5.000,00"
                value={income}
                disabled={blocked}
                onChange={(e) => {
                  setIncome(e.target.value.replace(/[^\d.,]/g, ''))
                  setErrors((x) => ({ ...x, incomeCents: '' }))
                }}
              />
            </div>
            {errors.incomeCents ? (
              <span className="field-error">{errors.incomeCents}</span>
            ) : (
              <span className="field-hint">Um valor aproximado. O Asaas pede para a análise da conta.</span>
            )}
          </div>
          {isCompany ? (
            <div className="field" data-invalid={errors.companyType ? '' : undefined}>
              <span className="field-label">Tipo de empresa</span>
              <Segmented
                label="Tipo de empresa"
                options={companyTypes}
                value={companyType as CompanyType}
                onChange={(v) => {
                  setCompanyType(v)
                  setErrors((x) => ({ ...x, companyType: '' }))
                }}
                scroll
              />
              {errors.companyType && <span className="field-error">{errors.companyType}</span>}
            </div>
          ) : (
            <div className="field" data-invalid={errors.birthDate ? '' : undefined}>
              <label htmlFor={`${id}-birth`}>Data de nascimento</label>
              <div className="input input-sm">
                <input
                  id={`${id}-birth`}
                  type="date"
                  value={birthDate}
                  disabled={blocked}
                  max={TODAY}
                  onChange={(e) => {
                    setBirthDate(e.target.value)
                    setErrors((x) => ({ ...x, birthDate: '' }))
                  }}
                />
              </div>
              {errors.birthDate ? (
                <span className="field-error">{errors.birthDate}</span>
              ) : (
                <span className="field-hint">De quem é dono(a) do CPF da loja.</span>
              )}
            </div>
          )}
          <div className="form-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving || blocked}>
              {saving ? 'Abrindo a conta…' : 'Ativar pagamentos'}
            </button>
          </div>
        </form>
      </section>
      )}
    </div>
  )
}

type MissingDraft = { document: string; email: string; whatsapp: string; zip: string; street: string; number: string; complement: string; district: string; city: string; state: string }
const emptyDraft: MissingDraft = { document: '', email: '', whatsapp: '', zip: '', street: '', number: '', complement: '', district: '', city: '', state: '' }

/**
 * Dados da loja que faltam para abrir a conta, preenchidos aqui mesmo. Salva
 * no mesmo cadastro de Configurações → Dados da loja (só os campos que faltam).
 */
function MissingDataCard({ fields, onSaved }: { fields: MissingField[]; onSaved: () => void }) {
  const id = useId()
  const [d, setD] = useState<MissingDraft>(emptyDraft)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [zipState, setZipState] = useState<'idle' | 'looking' | 'missing'>('idle')
  const lastZip = useRef('')
  const need = (f: MissingField) => fields.includes(f)

  // CEP completo: rua, bairro, cidade e UF vêm sozinhos.
  const zip = digits(d.zip)
  useEffect(() => {
    if (zip.length !== 8 || zip === lastZip.current) return
    lastZip.current = zip
    let alive = true
    setZipState('looking')
    void lookupZip(zip).then((found) => {
      if (!alive) return
      setZipState(found ? 'idle' : 'missing')
      if (found) setD((x) => ({ ...x, ...found }))
    })
    return () => {
      alive = false
    }
  }, [zip])

  const set = (k: keyof MissingDraft, v: string) => {
    setD((x) => ({ ...x, [k]: v }))
    const key = ['zip', 'street', 'number', 'complement', 'district', 'city', 'state'].includes(k) ? `address.${k}` : k
    if (errors[key]) setErrors((e) => ({ ...e, [key]: '' }))
  }

  function validate() {
    const e: Record<string, string> = {}
    if (need('document') && ![11, 14].includes(digits(d.document).length)) e.document = 'CPF tem 11 dígitos e CNPJ, 14.'
    if (need('email') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim())) e.email = 'Informe um e-mail válido.'
    if (need('whatsapp') && digits(d.whatsapp).length !== 11) e.whatsapp = 'Celular com DDD: 11 dígitos.'
    if (need('address')) {
      if (digits(d.zip).length !== 8) e['address.zip'] = 'CEP deve ter 8 dígitos.'
      if (!d.street.trim()) e['address.street'] = 'Informe a rua.'
      if (!d.number.trim()) e['address.number'] = 'Informe o número (ou s/n).'
      if (!d.district.trim()) e['address.district'] = 'Informe o bairro.'
      if (!d.city.trim()) e['address.city'] = 'Informe a cidade.'
      if (!/^[A-Za-z]{2}$/.test(d.state.trim())) e['address.state'] = 'Sigla do estado.'
    }
    return e
  }

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault()
    const e = validate()
    setErrors(e)
    setError('')
    if (Object.keys(e).length) return
    setSaving(true)
    try {
      await saveStore({
        ...(need('document') && { document: digits(d.document) }),
        ...(need('email') && { email: d.email.trim() }),
        ...(need('whatsapp') && { whatsapp: digits(d.whatsapp) }),
        ...(need('address') && {
          address: {
            zip: digits(d.zip),
            street: d.street.trim(),
            number: d.number.trim(),
            complement: d.complement.trim() || undefined,
            district: d.district.trim(),
            city: d.city.trim(),
            state: d.state.trim().toUpperCase(),
          },
        }),
      })
      toast('Dados da loja salvos. Agora é só abrir a conta.')
      onSaved()
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields)
        setError(Object.keys(err.fields).length ? 'Confira os campos marcados.' : err.message)
      } else setError('Não foi possível salvar agora. Tente de novo.')
      setSaving(false)
    }
  }

  const input = (
    k: keyof MissingDraft,
    label: string,
    opts: { key?: string; hint?: string; mask?: (v: string) => string; placeholder?: string; inputMode?: 'numeric' | 'tel' | 'email'; type?: string; maxLength?: number } = {},
  ) => {
    const { key = k, hint, mask, ...rest } = opts
    return (
      <div className="field" data-invalid={errors[key] ? '' : undefined}>
        <label htmlFor={`${id}-${k}`}>{label}</label>
        <div className="input input-sm">
          <input id={`${id}-${k}`} value={d[k]} aria-invalid={!!errors[key]} onChange={(e) => set(k, mask ? mask(e.target.value) : e.target.value)} {...rest} />
        </div>
        {errors[key] ? <span className="field-error">{errors[key]}</span> : hint && <span className="field-hint">{hint}</span>}
      </div>
    )
  }

  return (
    <section className="card reveal" style={stagger(3)}>
      <div className="card-head">
        <div>
          <h2>Complete os dados da loja</h2>
          <p>O Asaas pede estes dados para abrir a conta. Depois de salvar, o formulário de abertura aparece aqui.</p>
        </div>
      </div>
      <form className="form-stack" onSubmit={onSubmit} noValidate>
        <div className="form-note">
          <Icon name="info" size={18} />
          <span>
            O que você preencher aqui é salvo em <Link viewTransition to="/configuracoes" className="link">Dados da loja</Link>, o mesmo
            cadastro: não precisa preencher de novo lá.
          </span>
        </div>
        {error && (
          <div className="form-alert" role="alert">
            <Icon name="alert" size={18} />
            {error}
          </div>
        )}
        {need('document') && input('document', 'CNPJ ou CPF', { inputMode: 'numeric', mask: maskDocument, placeholder: '00.000.000/0000-00', hint: 'O titular da conta de recebimento.' })}
        {need('whatsapp') &&
          input('whatsapp', 'WhatsApp (celular)', { inputMode: 'tel', mask: maskPhone, placeholder: '(11) 99999-9999', hint: 'Aparece no rodapé da loja para os clientes.' })}
        {need('email') && input('email', 'E-mail de contato', { type: 'email', inputMode: 'email', maxLength: 120, hint: 'Aparece na loja e recebe os avisos de mensagens.' })}
        {need('address') && (
          <>
            {input('zip', 'CEP', {
              key: 'address.zip',
              inputMode: 'numeric',
              mask: maskZip,
              placeholder: '00000-000',
              hint: zipState === 'looking' ? 'Buscando o endereço…' : zipState === 'missing' ? 'CEP não encontrado. Preencha à mão.' : 'Rua, bairro e cidade vêm sozinhos.',
            })}
            {input('street', 'Rua', { key: 'address.street', maxLength: 200 })}
            <div className="settings-row settings-row-3">
              {input('number', 'Número', { key: 'address.number', maxLength: 20 })}
              {input('complement', 'Complemento', { key: 'address.complement', maxLength: 100 })}
              {input('district', 'Bairro', { key: 'address.district', maxLength: 100 })}
            </div>
            <div className="settings-row settings-row-city">
              {input('city', 'Cidade', { key: 'address.city', maxLength: 100 })}
              {input('state', 'UF', { key: 'address.state', maxLength: 2, mask: (v) => v.replace(/[^a-zA-Z]/g, '').toUpperCase() })}
            </div>
          </>
        )}
        <div className="form-actions">
          <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
            {saving ? 'Salvando…' : 'Salvar e continuar'}
          </button>
        </div>
      </form>
    </section>
  )
}

function AccountCard({ info, onChange }: { info: PaymentsInfo; onChange: (p: PaymentsInfo) => void }) {
  const account = info.account!
  const [busy, setBusy] = useState<'' | 'refresh' | 'approve'>('')
  const [error, setError] = useState('')
  const rejected = steps.some((s) => account.status[s.key] === 'REJECTED')

  async function run(kind: 'refresh' | 'approve') {
    setBusy(kind)
    setError('')
    try {
      const res = kind === 'refresh' ? await refreshPayments() : await approveSandbox()
      onChange(res)
      toast(res.account?.ready ? 'Conta aprovada' : 'Situação atualizada')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível consultar o Asaas agora.')
    } finally {
      setBusy('')
    }
  }

  return (
    <section className="card reveal" style={stagger(2)}>
      <div className="card-head">
        <div>
          <h2>Conta de recebimento</h2>
          <p>
            {account.ready
              ? 'Aprovada. As vendas pelo site caem nesta conta no Asaas.'
              : rejected
                ? 'Algo foi recusado na análise. Entre no Asaas para ver o motivo e enviar de novo.'
                : `O Asaas mandou um e-mail para ${account.email ?? 'o e-mail da loja'} com o link para criar a senha e enviar os documentos. Não achou? Confira o spam.`}
          </p>
        </div>
        <span className={account.ready ? 'chip chip-solid' : 'chip chip-dashed'}>{account.ready ? 'Pronta para vender' : 'Em aprovação'}</span>
      </div>

      {error && (
        <div className="form-alert" role="alert">
          <Icon name="alert" size={18} />
          {error}
        </div>
      )}

      <ul className="pay-status">
        {steps.map((s) => (
          <li key={s.key}>
            <span>{s.label}</span>
            <span className={chip[account.status[s.key]]}>
              {account.status[s.key] === 'APPROVED' && <Icon name="check" size={12} strokeWidth={2.6} />}
              {stepLabel[account.status[s.key]]}
            </span>
          </li>
        ))}
      </ul>

      <div className="pay-foot">
        <span className="muted">{account.checkedAt ? `Conferido em ${when.format(new Date(account.checkedAt))}` : 'Ainda não conferido'}</span>
        {info.sandbox && !account.ready && (
          <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => void run('approve')}>
            {busy === 'approve' ? 'Aprovando…' : 'Aprovar agora (teste)'}
          </button>
        )}
        <a className="btn btn-ghost btn-sm" href={info.sandbox ? 'https://sandbox.asaas.com' : 'https://www.asaas.com'} target="_blank" rel="noreferrer">
          Abrir o Asaas
        </a>
        <button type="button" className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => void run('refresh')}>
          {busy === 'refresh' ? 'Conferindo…' : 'Atualizar situação'}
        </button>
      </div>
      <FeeNote />
    </section>
  )
}

/** O que sai de cada venda, com o caminho para a explicação completa na Ajuda. */
function FeeNote() {
  return (
    <p className="field-hint pay-fee">
      Em cada venda paga, a Opta fica com 2% do valor e o Asaas desconta a tarifa dele (Pix ou cartão). O restante fica na conta da loja.{' '}
      <Link to="/ajuda?aba=pagamentos">Entenda as taxas e o split</Link>
    </p>
  )
}
