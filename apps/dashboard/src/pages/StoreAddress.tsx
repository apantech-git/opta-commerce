import { SLUG_COOLDOWN_HOURS, STORE_DOMAIN, typedSlug } from '@opta/shared'
import { useEffect, useId, useRef, useState } from 'react'
import { Icon } from '../components/Icon.tsx'
import { ApiError, api } from '../lib/api.ts'
import { reloadSession, storeUrl, useSession } from '../lib/auth.ts'
import { toast } from '../lib/toast.ts'

type StoreInfo = { slug: string; previousSlugs: string[]; slugChangedAt: string | null }

/** Quando a próxima troca fica liberada (null: já pode). Calculado ao carregar, fora da renderização. */
function nextChangeOf(info: StoreInfo): Date | null {
  if (!info.slugChangedAt) return null
  const at = new Date(new Date(info.slugChangedAt).getTime() + SLUG_COOLDOWN_HOURS * 3_600_000)
  return at.getTime() > Date.now() ? at : null
}
type Check = { slug: string; available: boolean; current: boolean; reason?: string }

const fmtDate = (d: Date) =>
  d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

/**
 * Etapa 3 da Aparência: o endereço da loja (`<nome>.serv.optacommerce.com.br`).
 * Confere se o nome está livre enquanto o lojista digita e troca só depois de
 * confirmar. O endereço antigo continua funcionando e leva para o novo.
 */
export function StoreAddress({ owner }: { owner: boolean }) {
  const session = useSession()
  const current = session?.store.slug ?? ''
  const inputId = useId()
  const [info, setInfo] = useState<StoreInfo | null>(null)
  const [nextChange, setNextChange] = useState<Date | null>(null)
  const load = (i: StoreInfo) => {
    setInfo(i)
    setNextChange(nextChangeOf(i))
  }
  const [typed, setTyped] = useState(current)
  const [check, setCheck] = useState<Check | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const confirmBox = useRef<HTMLDivElement>(null)

  // A confirmação aparece no formulário, acima da lista: rola até ela e põe o foco no botão.
  useEffect(() => {
    if (!confirming) return
    confirmBox.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    confirmBox.current?.querySelector<HTMLButtonElement>('.btn-primary')?.focus({ preventScroll: true })
  }, [confirming])

  useEffect(() => {
    api<StoreInfo>('/store')
      .then(load)
      .catch(() => setInfo(null))
  }, [current])

  // Confere o nome digitado (com uma pausa, para não perguntar a cada letra).
  const wanted = typed.replace(/-+$/, '')
  useEffect(() => {
    if (!wanted || wanted === current) return
    let live = true
    const timer = window.setTimeout(() => {
      api<Check>(`/store/slug-check?slug=${encodeURIComponent(wanted)}`)
        .then((c) => live && setCheck(c))
        .catch(() => live && setCheck(null))
    }, 350)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [wanted, current])

  const same = !wanted || wanted === current
  const result = !same && check?.slug === wanted ? check : null
  const checking = !same && !result
  const goingBack = !!info?.previousSlugs.includes(wanted)
  const waiting = !!nextChange && !goingBack
  const canChange = owner && !!result?.available && !result.current && !waiting && !saving

  async function onConfirm() {
    setSaving(true)
    setError('')
    try {
      const store = await api<StoreInfo>('/store/slug', { method: 'PATCH', body: { slug: wanted } })
      await reloadSession()
      load(store)
      setTyped(store.slug)
      setConfirming(false)
      toast(`Endereço trocado. A loja agora está em ${store.slug}.${STORE_DOMAIN}`)
    } catch (err) {
      setConfirming(false)
      setError(err instanceof ApiError ? (err.fields.slug ?? err.message) : 'Não foi possível trocar o endereço agora.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="ap-panel">
      <div className="ap-panel-head">
        <h2>Endereço da loja</h2>
        <p>É por ele que os clientes chegam na sua loja.</p>
      </div>

      <section className="ap-address-now">
        <small>Endereço atual</small>
        <a href={current ? storeUrl(current) : undefined} target="_blank" rel="noreferrer" className="ap-address-link">
          <span>
            <strong>{current}</strong>.{STORE_DOMAIN}
          </span>
          <Icon name="arrow" size={14} strokeWidth={2} />
        </a>
      </section>

      <fieldset className="ap-address-form" disabled={!owner || saving}>
        <div className="field" data-invalid={(result && !result.available) || error ? '' : undefined}>
          <label htmlFor={inputId}>Nome da loja no endereço</label>
          <div className="input input-sm ap-address-input">
            <input
              id={inputId}
              value={typed}
              maxLength={40}
              spellCheck={false}
              autoComplete="off"
              aria-describedby={`${inputId}-status`}
              onChange={(e) => {
                setTyped(typedSlug(e.target.value))
                setConfirming(false)
                setError('')
              }}
              onBlur={() => setTyped((t) => t.replace(/-+$/, '') || current)}
            />
          </div>
          <p className="ap-address-preview" aria-hidden="true">
            https://<strong>{wanted || '…'}</strong>.{STORE_DOMAIN}
          </p>
          <p className="ap-address-status" id={`${inputId}-status`} role="status" data-state={error ? 'error' : same ? 'same' : checking ? 'checking' : result?.available ? 'ok' : 'error'}>
            {error ? (
              <>
                <Icon name="alert" size={14} />
                {error}
              </>
            ) : same ? (
              'Digite o nome que você quer para a loja.'
            ) : checking ? (
              'Conferindo…'
            ) : result?.available ? (
              <>
                <Icon name="check" size={14} strokeWidth={2.4} />
                Disponível
              </>
            ) : (
              <>
                <Icon name="x" size={14} />
                {result?.reason ?? 'Esse endereço não está disponível.'}
              </>
            )}
          </p>
        </div>

        {waiting && nextChange && (
          <p className="ap-warn" role="status">
            <Icon name="alert" size={16} />
            Você trocou o endereço há pouco. A próxima troca fica liberada em {fmtDate(nextChange)}. Voltar a um endereço antigo pode agora.
          </p>
        )}

        {confirming ? (
          <div className="ap-address-confirm" role="group" aria-label="Confirmar troca" ref={confirmBox}>
            <p>
              Trocar <strong>{current}</strong> por <strong>{wanted}</strong>? Quem entrar por <strong>{current}</strong> vai direto para{' '}
              <strong>{wanted}</strong>.
            </p>
            <div className="ap-address-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirming(false)}>
                Cancelar
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={onConfirm} disabled={saving}>
                {saving ? 'Trocando…' : 'Confirmar troca'}
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn-primary" onClick={() => setConfirming(true)} disabled={!canChange}>
            Trocar endereço
          </button>
        )}
      </fieldset>

      <ul className="ap-address-notes">
        <li>Use letras, números e hífen. Acentos e espaços viram letras simples e hífen.</li>
        <li>O endereço antigo continua funcionando: quem entra por ele vai para o novo, na mesma página.</li>
        <li>Depois de trocar, a próxima troca fica liberada em {SLUG_COOLDOWN_HOURS} horas. Voltar a um endereço antigo pode a qualquer hora.</li>
        <li>No primeiro acesso, o endereço novo pode levar alguns segundos para abrir.</li>
      </ul>

      {!!info?.previousSlugs.length && (
        <section className="ap-address-old">
          <small>Endereços antigos: quem entra por eles vai para o atual</small>
          <ul>
            {info.previousSlugs.map((s) => (
              <li key={s}>
                <span>
                  {s}.{STORE_DOMAIN}
                </span>
                {owner && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={saving}
                    aria-label={`Voltar ao endereço ${s}`}
                    onClick={() => {
                      // Voltar a um endereço antigo da própria loja é sempre permitido: vai direto para a confirmação.
                      setTyped(s)
                      setError('')
                      setConfirming(true)
                    }}
                  >
                    Voltar a este
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
