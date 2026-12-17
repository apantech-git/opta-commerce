import {
  type Appearance,
  type AppearanceColors,
  type AppearanceTexts,
  contrast,
  HEX_COLOR,
  inkOn,
  INTRO_ANIMATION_INFO,
  INTRO_ANIMATIONS,
  INTRO_SECONDS,
  type AppearanceIntro,
  TEMPLATE_IDS,
  TEMPLATES,
  TEXT_FIELDS,
  STORE_DOMAIN,
  type TemplateId,
  templateTexts,
} from '@opta/shared'
import { type CSSProperties, type ReactNode, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../components/Icon.tsx'
import { Segmented } from '../components/Segmented.tsx'
import { ApiError } from '../lib/api.ts'
import { getAppearance, type PreviewPage, previewUrl, saveAppearance, type StoreAppearance } from '../lib/appearance.ts'
import { storeUrl, useSession } from '../lib/auth.ts'
import { uploadImage } from '../lib/catalog.ts'
import { stagger } from '../lib/motion.ts'
import { toast } from '../lib/toast.ts'
import { StoreAddress } from './StoreAddress.tsx'

/** O que está sendo editado: a aparência mais os endereços das imagens (para a prévia). */
type Draft = Appearance & { logoUrl: string | null; bannerUrl: string | null }
type Step = 'model' | 'edit' | 'address'

const toDraft = (a: StoreAppearance): Draft => ({
  template: a.template,
  logoImageId: a.logoImageId,
  bannerImageId: a.bannerImageId,
  colors: { ...a.colors },
  texts: { ...a.texts },
  intro: { ...a.intro },
  logoUrl: a.logoUrl,
  bannerUrl: a.bannerUrl,
})

const same = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Aparência da loja em duas etapas: primeiro o modelo, depois logo, cores,
 * banner e textos. A prévia ao vivo ocupa a maior parte da tela nas duas.
 */
export function AppearancePage() {
  const session = useSession()
  const owner = session?.role === 'owner'
  const [saved, setSaved] = useState<StoreAppearance | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  // `?etapa=endereco` (vindo das Configurações) abre direto no endereço.
  const [step, setStep] = useState<Step>(() =>
    new URLSearchParams(location.search).get('etapa') === 'endereco' ? 'address' : 'model',
  )
  const [loadError, setLoadError] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  // Seção aberta no editor e página da prévia andam juntas: abrir a Intro mostra a intro.
  const [open, setOpen] = useState<Section | null>('logo')
  const [page, setPage] = useState<PreviewPage>('inicio')

  function openSection(s: Section | null) {
    setOpen(s)
    if (s === 'intro') setPage('intro')
    else if (s && page === 'intro') setPage('inicio')
  }

  /** Texto reescrito direto na prévia: vai para o rascunho e abre a seção dele no editor. */
  function onEditText(field: keyof AppearanceTexts, value: string) {
    setDraft((d) => d && { ...d, texts: { ...d.texts, [field]: value } })
    setStep('edit')
    const section: Section = field.startsWith('hero') ? 'banner' : 'textos'
    if (open !== section) openSection(section)
  }

  function showPage(p: PreviewPage) {
    setPage(p)
    if (p === 'intro') {
      setStep('edit')
      setOpen('intro')
    }
  }

  useEffect(() => {
    getAppearance()
      .then((a) => {
        setSaved(a)
        setDraft(toDraft(a))
        // Quem já salvou volta direto para os ajustes; na primeira vez, começa pelo modelo.
        setStep((s) => (s === 'address' ? s : a.saved ? 'edit' : 'model'))
      })
      .catch((err) => setLoadError(err instanceof ApiError ? err.message : 'Não foi possível carregar a aparência da loja.'))
  }, [])

  const dirty = !!saved && !!draft && (!saved.saved || !same(toDraft(saved), draft))
  const changed = !!saved && !!draft && !same(toDraft(saved), draft)

  // Sair da página com alterações não salvas pede confirmação do navegador.
  useEffect(() => {
    if (!changed) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [changed])

  async function onSave() {
    if (!draft) return
    setSaving(true)
    setErrors({})
    try {
      const a = await saveAppearance(draft)
      setSaved(a)
      setDraft(toDraft(a))
      toast('Aparência salva. A loja já está com o visual novo.')
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) {
        setErrors(err.fields)
        setStep('edit')
        // Abre a seção do primeiro campo com problema.
        openSection(sectionOf(Object.keys(err.fields)[0]!))
        toast.error('Confira os campos marcados.')
      } else {
        toast.error(err instanceof ApiError ? err.message : 'Não foi possível salvar agora.')
      }
    } finally {
      setSaving(false)
    }
  }

  const slug = session?.store.slug ?? ''

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <h1>Aparência da loja</h1>
          <p>Escolha um modelo e ajuste com a cara da sua marca. A loja só muda quando você salvar.</p>
        </div>
        <div className="page-head-actions">
          <a className="btn btn-ghost" href={slug ? storeUrl(slug) : undefined} target="_blank" rel="noreferrer">
            Ver minha loja <Icon name="arrow" size={16} strokeWidth={2} className="i-arrow" />
          </a>
          {owner && (
            <button type="button" className="btn btn-primary" onClick={onSave} disabled={!dirty || saving || !draft}>
              {saving ? 'Salvando…' : saved?.saved ? 'Salvar alterações' : 'Salvar e publicar'}
            </button>
          )}
        </div>
      </div>

      {loadError ? (
        <div className="form-alert" role="alert">
          <Icon name="alert" size={18} />
          {loadError}
        </div>
      ) : !draft || !saved ? (
        <div className="loading-block">
          <span className="spinner" aria-label="Carregando" />
        </div>
      ) : (
        <>
          {!owner && (
            <div className="form-alert" role="status">
              <Icon name="lock" size={18} />
              Só o dono da loja pode mudar a aparência. Você pode ver como está.
            </div>
          )}
          <Steps step={step} onStep={setStep} template={TEMPLATES[draft.template].name} slug={slug} />
          <div className="ap-workspace reveal" style={stagger(1)}>
            <aside className="ap-side">
              {step === 'model' ? (
                <TemplateList
                  draft={draft}
                  live={saved.saved ? saved.template : null}
                  onPick={(id) => setDraft((d) => d && switchTemplate(d, id))}
                  onNext={() => setStep('edit')}
                />
              ) : step === 'address' ? (
                <StoreAddress owner={owner} />
              ) : (
                <Editor
                  draft={draft}
                  setDraft={setDraft}
                  errors={errors}
                  disabled={!owner}
                  open={open}
                  onOpen={openSection}
                  onChangeModel={() => setStep('model')}
                />
              )}
            </aside>
            <Preview
              slug={slug}
              draft={draft}
              page={page}
              onPage={showPage}
              editable={owner}
              onEdit={onEditText}
              changed={changed}
              onDiscard={() => setDraft(toDraft(saved))}
            />
          </div>
        </>
      )}
    </>
  )
}

/** As etapas, sempre clicáveis: dá para voltar ao modelo sem perder o que foi ajustado. */
function Steps({ step, onStep, template, slug }: { step: Step; onStep: (s: Step) => void; template: string; slug: string }) {
  const items: { id: Step; label: string; hint: string }[] = [
    { id: 'model', label: 'Escolher o modelo', hint: template },
    { id: 'edit', label: 'Personalizar', hint: 'Logo, cores, banner e textos' },
    { id: 'address', label: 'Endereço da loja', hint: `${slug}.${STORE_DOMAIN}` },
  ]
  return (
    <nav className="ap-steps reveal" style={stagger(1)} aria-label="Etapas">
      {items.map((s, i) => (
        <button key={s.id} type="button" className="ap-step" aria-current={step === s.id ? 'step' : undefined} onClick={() => onStep(s.id)}>
          <span className="ap-step-n num">{i + 1}</span>
          <span className="ap-step-text">
            <strong>{s.label}</strong>
            <small>{s.hint}</small>
          </span>
        </button>
      ))}
    </nav>
  )
}

/** Troca de modelo: cores da paleta do novo modelo; textos que o lojista não mexeu viram os do novo. */
function switchTemplate(d: Draft, id: TemplateId): Draft {
  if (d.template === id) return d
  const before = templateTexts(d.template)
  const after = templateTexts(id)
  const texts = Object.fromEntries(
    (Object.keys(after) as (keyof AppearanceTexts)[]).map((k) => [k, d.texts[k] === before[k] ? after[k] : d.texts[k]]),
  ) as AppearanceTexts
  return { ...d, template: id, colors: { ...TEMPLATES[id].palettes[0]!.colors }, texts }
}

// ---------- Etapa 1: modelos ----------

function TemplateList({ draft, live, onPick, onNext }: { draft: Draft; live: TemplateId | null; onPick: (id: TemplateId) => void; onNext: () => void }) {
  const current = TEMPLATES[draft.template]
  return (
    <div className="ap-panel">
      <div className="ap-panel-head">
        <h2>Modelos</h2>
        <p>Clique para ver na prévia com os seus produtos.</p>
      </div>
      <div className="tpl-list" role="radiogroup" aria-label="Modelos de loja">
        {TEMPLATE_IDS.map((id) => {
          const t = TEMPLATES[id]
          const selected = draft.template === id
          return (
            <button key={id} type="button" role="radio" aria-checked={selected} className="tpl-row" onClick={() => onPick(id)}>
              <MiniStore template={id} colors={selected ? draft.colors : t.palettes[0]!.colors} />
              <span className="tpl-row-text">
                <span className="tpl-name">
                  <strong>{t.name}</strong>
                  {live === id && <span className="chip chip-solid">Na loja</span>}
                </span>
                <span className="tpl-tagline">{t.tagline}</span>
              </span>
              <span className="tpl-check" aria-hidden="true">
                <Icon name="check" size={13} strokeWidth={2.6} />
              </span>
            </button>
          )
        })}
      </div>
      <div className="ap-panel-foot">
        <p className="tpl-desc">{current.description}</p>
        <button type="button" className="btn btn-primary ap-next" onClick={onNext}>
          Continuar com {current.name}
          <Icon name="arrow" size={16} strokeWidth={2} className="i-arrow" />
        </button>
      </div>
    </div>
  )
}

const miniVars = (c: AppearanceColors) =>
  ({ '--m-primary': c.primary, '--m-accent': c.accent, '--m-bg': c.background, '--m-text': c.text, '--m-on-primary': inkOn(c.primary) }) as CSSProperties

/** Miniatura desenhada de cada modelo, nas cores escolhidas. */
function MiniStore({ template, colors }: { template: TemplateId; colors: AppearanceColors }) {
  return (
    <span className="mini" data-template={template} style={miniVars(colors)} aria-hidden="true">
      {template === 'editorial' && (
        <>
          <span className="mini-bar">
            <i />
            <b />
            <i />
          </span>
          <span className="mini-ed-hero">
            <b />
            <b />
            <em />
          </span>
          <span className="mini-row">
            <i />
            <i />
            <i />
            <i />
          </span>
        </>
      )}
      {template === 'impacto' && (
        <>
          <span className="mini-im-hero">
            <span className="mini-im-blob" />
            <span className="mini-im-copy">
              <b />
              <b />
              <em />
            </span>
            <span className="mini-im-art">
              <span className="mini-im-badge" />
            </span>
          </span>
          <span className="mini-row mini-im-cards">
            <i />
            <i />
            <i />
          </span>
        </>
      )}
      {template === 'vitrine' && (
        <>
          <span className="mini-bar mini-vt-bar">
            <b />
            <span className="mini-vt-pill" />
            <i />
          </span>
          <span className="mini-vt-hero">
            <span className="mini-vt-word">Aa</span>
            <span className="mini-vt-photo" />
            <em />
          </span>
          <span className="mini-row mini-vt-cats">
            <i />
            <i />
            <i />
            <i />
          </span>
        </>
      )}
      {template === 'atelier' && (
        <span className="mini-at">
          <span className="mini-at-panel">
            <b />
            <b />
            <em />
          </span>
          <span className="mini-at-flow">
            <i />
            <i />
            <i />
            <i />
          </span>
        </span>
      )}
      {template === 'mercado' && (
        <>
          <span className="mini-mk-head">
            <b />
            <span className="mini-mk-search" />
            <i />
          </span>
          <span className="mini-mk-hero">
            <span className="mini-mk-promo" />
            <span className="mini-mk-side">
              <i />
              <i />
            </span>
          </span>
          <span className="mini-row mini-mk-row">
            <i />
            <i />
            <i />
            <i />
            <i />
          </span>
        </>
      )}
    </span>
  )
}

// ---------- Etapa 2: personalizar ----------

type SetDraft = React.Dispatch<React.SetStateAction<Draft | null>>
type Section = 'logo' | 'cores' | 'banner' | 'textos' | 'intro'

/** Em que seção do editor fica cada campo (para abrir a certa quando o salvar recusa). */
function sectionOf(field: string): Section {
  if (field.startsWith('colors')) return 'cores'
  if (field === 'logoImageId') return 'logo'
  if (field.startsWith('intro')) return 'intro'
  if (/^(bannerImageId|texts\.hero)/.test(field)) return 'banner'
  return 'textos'
}

function Editor({
  draft,
  setDraft,
  errors,
  disabled,
  open,
  onOpen,
  onChangeModel,
}: {
  draft: Draft
  setDraft: SetDraft
  errors: Record<string, string>
  disabled: boolean
  open: Section | null
  onOpen: (s: Section | null) => void
  onChangeModel: () => void
}) {
  const setColors = (c: Partial<AppearanceColors>) => setDraft((d) => d && { ...d, colors: { ...d.colors, ...c } })
  const setTexts = (t: Partial<AppearanceTexts>) => setDraft((d) => d && { ...d, texts: { ...d.texts, ...t } })
  const palettes = TEMPLATES[draft.template].palettes
  const lowContrast = contrast(draft.colors.text, draft.colors.background) < 4.5
  const has = (prefix: string) => Object.keys(errors).some((k) => k === prefix || k.startsWith(`${prefix}.`))

  const toggle = (s: Section) => onOpen(open === s ? null : s)

  return (
    <div className="ap-panel">
      <div className="ap-model">
        <span>
          <small>Modelo</small>
          <strong>{TEMPLATES[draft.template].name}</strong>
        </span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onChangeModel}>
          Trocar modelo
        </button>
      </div>

      <fieldset className="ap-editor" disabled={disabled}>
        <Accordion
          title="Logo"
          summary={draft.logoUrl ? 'Enviado' : 'Sem logo: mostra o nome da loja'}
          open={open === 'logo'}
          onToggle={() => toggle('logo')}
          invalid={has('logoImageId')}
        >
          <p className="ap-help">PNG com fundo transparente fica melhor. Em fundos escuros, o logo aparece em branco.</p>
          <ImageField
            kind="logo"
            url={draft.logoUrl}
            onChange={(img) => setDraft((d) => d && { ...d, logoImageId: img?.id ?? null, logoUrl: img?.url ?? null })}
            error={errors.logoImageId}
          />
        </Accordion>

        <Accordion
          title="Cores"
          summary={
            <span className="ap-swatches">
              {[draft.colors.primary, draft.colors.accent, draft.colors.background, draft.colors.text].map((c, i) => (
                <i key={i} style={{ background: c }} />
              ))}
            </span>
          }
          open={open === 'cores'}
          onToggle={() => toggle('cores')}
          invalid={has('colors')}
        >
          <div className="ap-palettes" role="group" aria-label="Paletas sugeridas">
            {palettes.map((p) => {
              const on = (Object.keys(p.colors) as (keyof AppearanceColors)[]).every((k) => p.colors[k] === draft.colors[k])
              return (
                <button key={p.name} type="button" className="ap-palette" aria-pressed={on} onClick={() => setColors(p.colors)}>
                  <span className="ap-swatches">
                    {[p.colors.primary, p.colors.accent, p.colors.background, p.colors.text].map((c, i) => (
                      <i key={i} style={{ background: c }} />
                    ))}
                  </span>
                  {p.name}
                </button>
              )
            })}
          </div>
          <div className="ap-colors">
            <ColorField label="Principal" hint="Botões, faixas e destaques" value={draft.colors.primary} onChange={(v) => setColors({ primary: v })} error={errors['colors.primary']} />
            <ColorField label="De apoio" hint="Selos e chamadas" value={draft.colors.accent} onChange={(v) => setColors({ accent: v })} error={errors['colors.accent']} />
            <ColorField label="Fundo" hint="Fundo das páginas" value={draft.colors.background} onChange={(v) => setColors({ background: v })} error={errors['colors.background']} />
            <ColorField label="Texto" hint="Títulos e textos" value={draft.colors.text} onChange={(v) => setColors({ text: v })} error={errors['colors.text']} />
          </div>
          {lowContrast && (
            <p className="ap-warn" role="status">
              <Icon name="alert" size={16} />O texto fica difícil de ler sobre esse fundo. Escolha um texto mais escuro ou um fundo mais claro.
            </p>
          )}
        </Accordion>

        <Accordion
          title="Banner e chamada"
          summary={draft.bannerUrl ? `Com foto · ${draft.texts.heroTitle}` : draft.texts.heroTitle}
          open={open === 'banner'}
          onToggle={() => toggle('banner')}
          invalid={has('bannerImageId') || Object.keys(errors).some((k) => k.startsWith('texts.hero'))}
        >
          <p className="ap-help">A primeira coisa que o cliente vê. Use uma foto larga, de pelo menos 1600 px.</p>
          <ImageField
            kind="banner"
            url={draft.bannerUrl}
            onChange={(img) => setDraft((d) => d && { ...d, bannerImageId: img?.id ?? null, bannerUrl: img?.url ?? null })}
            error={errors.bannerImageId}
          />
          <TextField label="Chamada" max={40} value={draft.texts.heroEyebrow} onChange={(v) => setTexts({ heroEyebrow: v })} error={errors['texts.heroEyebrow']} hint="Linha curta acima do título. Ex.: Nova coleção" />
          <TextField label="Título" max={80} value={draft.texts.heroTitle} onChange={(v) => setTexts({ heroTitle: v })} error={errors['texts.heroTitle']} />
          <TextField label="Texto" max={220} multiline value={draft.texts.heroSubtitle} onChange={(v) => setTexts({ heroSubtitle: v })} error={errors['texts.heroSubtitle']} />
          <TextField label="Botão" max={28} value={draft.texts.heroCta} onChange={(v) => setTexts({ heroCta: v })} error={errors['texts.heroCta']} />
        </Accordion>

        <Accordion
          title="Textos da loja"
          summary={draft.texts.announcement ? 'Com faixa de aviso' : 'Sem faixa de aviso'}
          open={open === 'textos'}
          onToggle={() => toggle('textos')}
          invalid={['texts.announcement', 'texts.featuredTitle', 'texts.about'].some((k) => errors[k])}
        >
          <TextField
            label="Faixa de aviso"
            max={120}
            value={draft.texts.announcement}
            onChange={(v) => setTexts({ announcement: v })}
            error={errors['texts.announcement']}
            hint="Aparece no topo da loja. Ex.: Frete grátis acima de R$ 299. Deixe vazio para esconder."
          />
          <TextField label="Título da vitrine" max={50} value={draft.texts.featuredTitle} onChange={(v) => setTexts({ featuredTitle: v })} error={errors['texts.featuredTitle']} />
          <TextField label="Sobre a loja" max={400} multiline value={draft.texts.about} onChange={(v) => setTexts({ about: v })} error={errors['texts.about']} hint="Um parágrafo curto, mostrado no rodapé." />
        </Accordion>

        <Accordion
          title="Intro"
          summary={draft.intro.enabled ? `${INTRO_ANIMATION_INFO[draft.intro.animation].name}, ${secondsLabel(draft.intro.seconds)}` : 'Desligada'}
          open={open === 'intro'}
          onToggle={() => toggle('intro')}
          invalid={has('intro')}
        >
          <IntroEditor draft={draft} setDraft={setDraft} errors={errors} />
        </Accordion>
      </fieldset>
    </div>
  )
}

const secondsLabel = (s: number) => `${s.toFixed(1).replace('.', ',')} s`

/** Tela de abertura da loja: liga e desliga, efeito de entrada, frase, fundo e tempo. */
function IntroEditor({ draft, setDraft, errors }: { draft: Draft; setDraft: SetDraft; errors: Record<string, string> }) {
  const intro = draft.intro
  const set = (i: Partial<AppearanceIntro>) => setDraft((d) => d && { ...d, intro: { ...d.intro, ...i } })
  const bg = intro.background === 'primary' ? draft.colors.primary : draft.colors.background
  const ink = intro.background === 'primary' ? inkOn(draft.colors.primary) : draft.colors.text
  const backgrounds = [
    { id: 'primary', label: 'Cor principal', color: draft.colors.primary },
    { id: 'background', label: 'Fundo da loja', color: draft.colors.background },
  ] as const

  return (
    <>
      <p className="ap-help">A tela com a sua logo que abre a loja. Aparece uma vez por visita, e um toque do cliente pula.</p>
      <label className="check">
        <input type="checkbox" checked={intro.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        <span className="check-box" aria-hidden="true">
          <Icon name="check" size={14} strokeWidth={2.6} />
        </span>
        Mostrar a intro ao abrir a loja
      </label>

      {/* Desligada: as opções ficam travadas (e a prévia para), mas guardam o que foi escolhido. */}
      <fieldset className="ap-intro-options" disabled={!intro.enabled}>
        <div className="field">
          <span className="field-label">Efeito de entrada</span>
          <div className="ap-anims" role="radiogroup" aria-label="Efeito de entrada">
            {INTRO_ANIMATIONS.map((id) => {
              const info = INTRO_ANIMATION_INFO[id]
              return (
                <button key={id} type="button" role="radio" aria-checked={intro.animation === id} className="ap-anim" data-anim={id} onClick={() => set({ animation: id })}>
                  <span className="ap-anim-demo" style={{ background: bg, color: ink }} aria-hidden="true">
                    {draft.logoUrl ? <img src={draft.logoUrl} alt="" data-invert={(intro.background === 'primary' && ink === '#ffffff') || undefined} /> : <b />}
                    <i />
                  </span>
                  <span className="ap-anim-text">
                    <strong>{info.name}</strong>
                    <small>{info.description}</small>
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <TextField
          label="Frase"
          max={80}
          value={intro.text}
          onChange={(v) => set({ text: v })}
          error={errors['intro.text']}
          hint="Aparece abaixo da logo. Ex.: Feito à mão em Campinas. Vazio, mostra “Carregando a loja”."
        />

        <div className="field">
          <span className="field-label">Fundo</span>
          <div className="ap-palettes" role="radiogroup" aria-label="Fundo da intro">
            {backgrounds.map((b) => (
              <button key={b.id} type="button" role="radio" aria-checked={intro.background === b.id} className="ap-palette" onClick={() => set({ background: b.id })}>
                <span className="ap-swatches">
                  <i style={{ background: b.color }} />
                </span>
                {b.label}
              </button>
            ))}
          </div>
        </div>

        <div className="field ap-seconds" data-invalid={errors['intro.seconds'] ? '' : undefined}>
          <div className="field-label-row">
            <label htmlFor="ap-intro-seconds">Tempo na tela</label>
            <output htmlFor="ap-intro-seconds" className="num">
              {secondsLabel(intro.seconds)}
            </output>
          </div>
          <input
            id="ap-intro-seconds"
            type="range"
            min={INTRO_SECONDS.min}
            max={INTRO_SECONDS.max}
            step={INTRO_SECONDS.step}
            value={intro.seconds}
            aria-valuetext={secondsLabel(intro.seconds)}
            style={{ '--p': `${((intro.seconds - INTRO_SECONDS.min) / (INTRO_SECONDS.max - INTRO_SECONDS.min)) * 100}%` } as CSSProperties}
            onChange={(e) => set({ seconds: Math.round(Number(e.target.value) * 10) / 10 })}
          />
          <div className="ap-seconds-scale" aria-hidden="true">
            {[1, 2, 3, 4].map((n) => (
              <span key={n}>{n} s</span>
            ))}
          </div>
          {errors['intro.seconds'] ? <span className="field-error">{errors['intro.seconds']}</span> : <span className="field-hint">Quanto tempo a logo fica na tela antes de mostrar a loja.</span>}
        </div>
      </fieldset>
    </>
  )
}

/** Seção que abre e fecha; fechada, mostra um resumo do que está escolhido. */
function Accordion({ title, summary, open, onToggle, invalid, children }: { title: string; summary: ReactNode; open: boolean; onToggle: () => void; invalid?: boolean; children: ReactNode }) {
  const id = useId()
  return (
    <section className="ap-acc" data-open={open || undefined} data-invalid={invalid || undefined}>
      <button type="button" className="ap-acc-head" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <span className="ap-acc-title">
          <strong>{title}</strong>
          {!open && <span className="ap-acc-summary">{summary}</span>}
        </span>
        {invalid && <Icon name="alert" size={16} />}
        <Icon name={open ? 'minus' : 'plus'} size={16} className="ap-acc-chevron" />
      </button>
      {open && (
        <div className="ap-acc-body" id={id}>
          {children}
        </div>
      )}
    </section>
  )
}

function TextField(props: { label: string; value: string; onChange: (v: string) => void; max: number; multiline?: boolean; hint?: string; error?: string }) {
  const id = useId()
  const left = props.max - props.value.length
  return (
    <div className="field" data-invalid={props.error ? '' : undefined}>
      <div className="field-label-row">
        <label htmlFor={id}>{props.label}</label>
        {left <= 20 && <small className="muted num">{left}</small>}
      </div>
      {props.multiline ? (
        <textarea id={id} className="textarea ap-textarea" value={props.value} maxLength={props.max} onChange={(e) => props.onChange(e.target.value)} />
      ) : (
        <div className="input input-sm">
          <input id={id} value={props.value} maxLength={props.max} onChange={(e) => props.onChange(e.target.value)} />
        </div>
      )}
      {props.error ? <span className="field-error">{props.error}</span> : props.hint && <span className="field-hint">{props.hint}</span>}
    </div>
  )
}

function ColorField({ label, hint, value, onChange, error }: { label: string; hint: string; value: string; onChange: (v: string) => void; error?: string }) {
  const id = useId()
  const [typed, setTyped] = useState(value)
  // Acompanha a cor quando ela muda por fora (paleta, troca de modelo).
  const [last, setLast] = useState(value)
  if (last !== value) {
    setLast(value)
    setTyped(value)
  }
  return (
    <div className="ap-color" data-invalid={error ? '' : undefined}>
      <label className="ap-color-swatch" style={{ background: value }}>
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={`${label}: escolher cor`} />
      </label>
      <div className="ap-color-text">
        <label htmlFor={id}>{label}</label>
        <small>{error ?? hint}</small>
      </div>
      <input
        id={id}
        className="ap-hex num"
        value={typed}
        maxLength={7}
        spellCheck={false}
        onChange={(e) => {
          const v = e.target.value.trim()
          setTyped(v)
          const hex = v.startsWith('#') ? v : `#${v}`
          if (HEX_COLOR.test(hex)) onChange(hex.toLowerCase())
        }}
        onBlur={() => setTyped(value)}
      />
    </div>
  )
}

function ImageField({ kind, url, onChange, error }: { kind: 'logo' | 'banner'; url: string | null; onChange: (img: { id: string; url: string } | null) => void; error?: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  async function onFile(file: File | undefined) {
    if (!file) return
    setBusy(true)
    try {
      const img = await uploadImage(file)
      onChange({ id: img.id, url: img.url })
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Não foi possível enviar a imagem.')
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <div className="ap-image" data-kind={kind} data-invalid={error ? '' : undefined}>
      <div className="ap-image-box">
        {url ? <img src={url} alt="" /> : <span className="muted">{kind === 'logo' ? 'Sem logo' : 'Sem banner: o modelo usa a foto de um produto ou a cor principal'}</span>}
        {busy && <span className="spinner" aria-label="Enviando" />}
      </div>
      <div className="ap-image-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => input.current?.click()} disabled={busy}>
          {url ? 'Trocar' : kind === 'logo' ? 'Enviar logo' : 'Enviar banner'}
        </button>
        {url && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(null)} disabled={busy}>
            Remover
          </button>
        )}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => onFile(e.target.files?.[0])} />
      {error && <span className="field-error">{error}</span>}
    </div>
  )
}

// ---------- Prévia ao vivo ----------

type Device = 'desktop' | 'mobile'
const WIDTH: Record<Device, number> = { desktop: 1280, mobile: 390 }

function Preview({
  slug,
  draft,
  page,
  onPage,
  editable,
  onEdit,
  changed,
  onDiscard,
}: {
  slug: string
  draft: Draft
  page: PreviewPage
  onPage: (p: PreviewPage) => void
  /** O lojista pode reescrever os textos clicando neles na prévia. */
  editable: boolean
  onEdit: (field: keyof AppearanceTexts, value: string) => void
  changed: boolean
  onDiscard: () => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [device, setDevice] = useState<Device>('desktop')
  const [size, setSize] = useState({ w: 0, h: 0 })
  // Conta os avisos de 'pronta' da loja: a cada recarga do iframe, manda a aparência de novo.
  const [ready, setReady] = useState(0)
  const src = useMemo(() => (slug ? previewUrl(slug, page) : ''), [slug, page])
  const origin = src ? new URL(src).origin : ''

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // O texto digitado na prévia chega aqui; a referência evita refazer o ouvinte a cada letra.
  const edit = useRef(onEdit)
  useEffect(() => {
    edit.current = onEdit
  }, [onEdit])

  // A loja avisa quando está pronta para receber a aparência, e manda os textos reescritos nela.
  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (e.origin !== origin) return
      if (e.data?.type === 'opta:ready') setReady((n) => n + 1)
      if (e.data?.type === 'opta:edit') {
        const { field, value } = e.data as { field: unknown; value: unknown }
        if (typeof field !== 'string' || !Object.hasOwn(TEXT_FIELDS, field) || typeof value !== 'string') return
        const key = field as keyof AppearanceTexts
        edit.current(key, value.slice(0, TEXT_FIELDS[key].max))
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [origin])

  // A loja é desenhada na largura real (computador ou celular) e reduzida para caber no quadro.
  const width = WIDTH[device]
  const inset = device === 'mobile' ? 20 : 0
  const scale = size.w ? Math.min(1, (size.w - inset * 2) / width) : 1
  const height = size.h ? (size.h - inset * 2) / scale : 760

  useEffect(() => {
    if (!ready || !frame.current?.contentWindow) return
    frame.current.contentWindow.postMessage({ type: 'opta:appearance', appearance: draft, scale, editable }, origin)
  }, [ready, draft, origin, scale, editable])

  return (
    <section className="card ap-preview" aria-label="Prévia da loja">
      <div className="ap-preview-head">
        <Segmented
          label="Página da prévia"
          options={[
            { value: 'intro', label: 'Intro' },
            { value: 'inicio', label: 'Início' },
            { value: 'catalogo', label: 'Catálogo' },
            { value: 'produto', label: 'Produto' },
          ]}
          value={page}
          onChange={onPage}
        />
        <Segmented
          label="Tamanho da prévia"
          options={[
            { value: 'desktop', label: 'Computador' },
            { value: 'mobile', label: 'Celular' },
          ]}
          value={device}
          onChange={setDevice}
        />
        {editable && page !== 'intro' && (
          <span className="ap-preview-tip">
            <Icon name="pencil" size={14} />
            Clique num texto da loja para reescrever
          </span>
        )}
        {changed ? (
          <span className="ap-unsaved">
            <i aria-hidden="true" />
            Alterações não salvas
            <button type="button" className="link" onClick={onDiscard}>
              Descartar
            </button>
          </span>
        ) : (
          <span className="muted ap-unsaved">Igual à loja no ar</span>
        )}
      </div>
      <div className="ap-stage" ref={box} data-device={device}>
        {src && (
          <iframe
            ref={frame}
            src={src}
            title="Prévia da loja"
            className="ap-frame"
            data-device={device}
            style={{ width, height, transform: `scale(${scale})`, top: inset }}
          />
        )}
      </div>
    </section>
  )
}
