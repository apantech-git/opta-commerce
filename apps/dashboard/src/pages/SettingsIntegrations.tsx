import { type FormEvent, useId, useState } from 'react'
import { Icon } from '../components/Icon.tsx'
import { ApiError } from '../lib/api.ts'
import { getMarketing, type Marketing, type MarketingUpdate, saveMarketing } from '../lib/marketing.ts'
import { stagger } from '../lib/motion.ts'
import { toast } from '../lib/toast.ts'
import { useLoad } from '../lib/useLoad.ts'

type Draft = { ga4Id: string; ga4Secret: string; metaPixelId: string }

const toDraft = (m: Marketing): Draft => ({ ga4Id: m.ga4Id ?? '', ga4Secret: '', metaPixelId: m.metaPixelId ?? '' })

/** Integrações de medição: Google Analytics 4 e Pixel da Meta na loja virtual. */
export function IntegrationsTab() {
  const id = useId()
  const { data, error, set } = useLoad('marketing', getMarketing, 'Não foi possível carregar as integrações.')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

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

  const d = draft ?? toDraft(data)
  const base = toDraft(data)
  const changed = d.ga4Id.trim() !== base.ga4Id || d.metaPixelId.trim() !== base.metaPixelId || d.ga4Secret.trim() !== ''

  const update = (k: keyof Draft, v: string) => {
    setDraft({ ...d, [k]: v })
    if (errors[k]) setErrors((e) => ({ ...e, [k]: '' }))
  }

  async function save(body: MarketingUpdate, done: string) {
    setSaving(true)
    setFormError('')
    try {
      const saved = await saveMarketing(body)
      set(saved)
      setDraft(null)
      setErrors({})
      toast(done)
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields)
        setFormError(Object.keys(err.fields).length ? 'Confira os campos marcados.' : err.message)
      } else setFormError('Não foi possível salvar agora. Tente de novo.')
    } finally {
      setSaving(false)
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    const body: MarketingUpdate = { ga4Id: d.ga4Id.trim(), metaPixelId: d.metaPixelId.trim() }
    if (d.ga4Secret.trim()) body.ga4Secret = d.ga4Secret.trim()
    void save(body, 'Integrações salvas. A loja já usa os novos códigos.')
  }

  const field = (k: keyof Draft, label: string, hint: string, extra: { placeholder?: string; type?: string } = {}) => (
    <div className="field" data-invalid={errors[k] ? '' : undefined}>
      <label htmlFor={`${id}-${k}`}>{label}</label>
      <div className="input input-sm">
        <input
          id={`${id}-${k}`}
          value={d[k]}
          aria-invalid={!!errors[k]}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => update(k, e.target.value)}
          {...extra}
        />
      </div>
      {errors[k] ? <span className="field-error">{errors[k]}</span> : <span className="field-hint">{hint}</span>}
    </div>
  )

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
              <h2>Google Analytics</h2>
              <p>Visitas, produtos vistos, sacola e vendas da loja no seu Google Analytics 4.</p>
            </div>
            <span className={data.ga4Id ? 'chip chip-solid' : 'chip chip-outline'}>{data.ga4Id ? 'Ativo' : 'Desligado'}</span>
          </div>
          <div className="form-stack">
            {field('ga4Id', 'ID de medição', 'No Google Analytics: Administrador, Fluxos de dados, o fluxo da Web. Começa com G-.', {
              placeholder: 'G-XXXXXXXXXX',
            })}
            {field(
              'ga4Secret',
              'Chave secreta do Measurement Protocol',
              data.ga4SecretSet
                ? 'Chave guardada. Para trocar, cole a nova. Sem ela, compras no Pix pagas depois de sair da loja não entram no Google.'
                : 'Opcional e recomendada: no mesmo fluxo, "Chaves secretas da API do Measurement Protocol", crie uma e cole aqui.',
              { placeholder: data.ga4SecretSet ? '•••••••••••• (guardada)' : 'Cole a chave', type: 'password' },
            )}
            {data.ga4SecretSet && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ alignSelf: 'flex-start' }}
                disabled={saving}
                onClick={() => void save({ ga4Secret: '' }, 'Chave secreta removida.')}
              >
                Remover a chave secreta
              </button>
            )}
          </div>
        </section>

        <section className="card reveal" style={stagger(3)}>
          <div className="card-head">
            <div>
              <h2>Pixel da Meta</h2>
              <p>Mede as visitas e as vendas que vêm dos anúncios no Instagram e no Facebook.</p>
            </div>
            <span className={data.metaPixelId ? 'chip chip-solid' : 'chip chip-outline'}>{data.metaPixelId ? 'Ativo' : 'Desligado'}</span>
          </div>
          <div className="form-stack">
            {field('metaPixelId', 'ID do pixel', 'No Gerenciador de Eventos da Meta: Fontes de dados, o seu pixel. Só números.', {
              placeholder: '123456789012345',
            })}
          </div>
        </section>

        <section className="card settings-wide reveal" style={stagger(4)}>
          <div className="card-head">
            <div>
              <h2>Como funciona na loja</h2>
            </div>
          </div>
          <ul className="facts">
            <li>
              <Icon name="lock" size={16} />
              <span>
                Com alguma integração ligada, a loja mostra um aviso de cookies. Nada é medido antes de o cliente aceitar, como pede a LGPD, e a
                política de privacidade da loja passa a citar o Google e a Meta.
              </span>
            </li>
            <li>
              <Icon name="eye" size={16} />
              <span>São enviados: produto visto, adicionado à sacola, início do checkout e compra, com os valores. Nome, e-mail e CPF do cliente não são enviados.</span>
            </li>
            <li>
              <Icon name="money" size={16} />
              <span>
                Com a chave secreta, a compra vai ao Google pela Opta assim que o pagamento é confirmado, mesmo se o cliente pagou o Pix e fechou a
                página.
              </span>
            </li>
          </ul>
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
