/**
 * Aparência da loja: o modelo (template) escolhido e o que o lojista ajusta
 * por cima dele (logo, cores, banner e textos). A mesma forma é usada pela API
 * (validação e gravação), pelo Dashboard (editor) e pela loja (renderização).
 */

export const TEMPLATE_IDS = ['editorial', 'impacto', 'vitrine', 'atelier', 'mercado'] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

export type AppearanceColors = {
  /** Cor principal: fundo do banner no Impacto, botões e destaques nos outros. */
  primary: string;
  /** Cor de apoio: selos, chamadas e o botão de compra no Impacto. */
  accent: string;
  /** Fundo da página. */
  background: string;
  /** Texto principal. */
  text: string;
};

export type AppearanceTexts = {
  /** Faixa fina no topo (frete grátis, cupom de boas-vindas...). Vazio esconde. */
  announcement: string;
  /** Linha curta acima do título do banner. */
  heroEyebrow: string;
  heroTitle: string;
  heroSubtitle: string;
  /** Texto do botão do banner. */
  heroCta: string;
  /** Título da vitrine de produtos. */
  featuredTitle: string;
  /** Um parágrafo sobre a loja (rodapé e seção de marca). */
  about: string;
};

/** Nome de cada texto (como o lojista vê no editor), o limite de caracteres e se pode ficar vazio. */
export const TEXT_FIELDS: Record<keyof AppearanceTexts, { label: string; max: number; required: boolean; multiline: boolean }> = {
  announcement: { label: 'Faixa de aviso', max: 120, required: false, multiline: false },
  heroEyebrow: { label: 'Chamada do banner', max: 40, required: false, multiline: false },
  heroTitle: { label: 'Título do banner', max: 80, required: true, multiline: true },
  heroSubtitle: { label: 'Texto do banner', max: 220, required: false, multiline: true },
  heroCta: { label: 'Botão do banner', max: 28, required: true, multiline: false },
  featuredTitle: { label: 'Título da vitrine', max: 50, required: true, multiline: false },
  about: { label: 'Sobre a loja', max: 400, required: false, multiline: true },
};

/** Efeitos de entrada da intro (a tela com a logo que abre a loja). */
export const INTRO_ANIMATIONS = ['fade', 'zoom', 'rise', 'focus', 'curtain'] as const;
export type IntroAnimation = (typeof INTRO_ANIMATIONS)[number];

/** Tempo da intro na tela, em segundos (o lojista escolhe numa barra). */
export const INTRO_SECONDS = { min: 1, max: 4, step: 0.1, default: 2.2 } as const;

/** Segundos válidos: dentro do intervalo, com uma casa decimal. */
export const introSeconds = (v: unknown): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : INTRO_SECONDS.default;
  return Math.round(Math.min(INTRO_SECONDS.max, Math.max(INTRO_SECONDS.min, n)) * 10) / 10;
};

export const INTRO_BACKGROUNDS = ['primary', 'background'] as const;
export type IntroBackground = (typeof INTRO_BACKGROUNDS)[number];

export type AppearanceIntro = {
  /** Mostra a intro na primeira página que o cliente abre em cada visita. */
  enabled: boolean;
  animation: IntroAnimation;
  /** Frase abaixo da logo. Vazio mostra a mensagem de carregamento. */
  text: string;
  /** Fundo da intro: a cor principal ou o fundo da loja. */
  background: IntroBackground;
  /** Quanto tempo fica na tela antes de sair, de 1 a 4 segundos. */
  seconds: number;
};

export const INTRO_ANIMATION_INFO: Record<IntroAnimation, { name: string; description: string }> = {
  fade: { name: 'Suave', description: 'A logo e o texto aparecem devagar.' },
  zoom: { name: 'Aproximar', description: 'A logo cresce até o tamanho certo.' },
  rise: { name: 'Subir', description: 'Logo e texto sobem, um depois do outro.' },
  focus: { name: 'Foco', description: 'Começa desfocada e entra em foco.' },
  curtain: { name: 'Cortina', description: 'No fim, a tela sobe e revela a loja.' },
};

export const defaultIntro = (): AppearanceIntro => ({ enabled: true, animation: 'fade', text: '', background: 'primary', seconds: INTRO_SECONDS.default });

export type Appearance = {
  template: TemplateId;
  logoImageId: string | null;
  bannerImageId: string | null;
  colors: AppearanceColors;
  texts: AppearanceTexts;
  intro: AppearanceIntro;
};

/** Como a loja recebe: com os endereços das imagens já resolvidos. */
export type ResolvedAppearance = Appearance & { logoUrl: string | null; bannerUrl: string | null };

export type TemplateInfo = {
  id: TemplateId;
  name: string;
  tagline: string;
  description: string;
  /** Paletas sugeridas; a primeira é a padrão do modelo. */
  palettes: { name: string; colors: AppearanceColors }[];
};

export const TEMPLATES: Record<TemplateId, TemplateInfo> = {
  editorial: {
    id: 'editorial',
    name: 'Editorial',
    tagline: 'Fotos grandes, muito respiro',
    description: 'Visual de revista: banner em tela cheia com a foto da coleção, títulos em caixa alta e produtos em grade limpa. Bom para moda, acessórios e marcas autorais.',
    palettes: [
      { name: 'Papel', colors: { primary: '#141414', accent: '#8a7a66', background: '#ffffff', text: '#141414' } },
      { name: 'Areia', colors: { primary: '#3b3128', accent: '#b08d68', background: '#f6f2ec', text: '#2a231c' } },
      { name: 'Noite', colors: { primary: '#f2efe9', accent: '#c9b79c', background: '#121212', text: '#f2efe9' } },
    ],
  },
  impacto: {
    id: 'impacto',
    name: 'Impacto',
    tagline: 'Cor forte e chamadas de oferta',
    description: 'Banner colorido com o produto em destaque, títulos grossos e selo de promoção. Bom para lançamentos, esportes, calçados e lojas com muitas ofertas.',
    palettes: [
      { name: 'Elétrico', colors: { primary: '#1636c9', accent: '#a6f000', background: '#ffffff', text: '#0b1033' } },
      { name: 'Brasa', colors: { primary: '#d9381e', accent: '#ffd23f', background: '#fffaf5', text: '#2b0d06' } },
      { name: 'Floresta', colors: { primary: '#0f5c3a', accent: '#f4c430', background: '#f7faf7', text: '#0a2618' } },
    ],
  },
  vitrine: {
    id: 'vitrine',
    name: 'Vitrine',
    tagline: 'Suave, com cartões arredondados',
    description: 'Fundo claro, cartões com cantos arredondados e categorias em destaque logo no início. Bom para lojas com várias categorias e para quem quer um visual leve.',
    palettes: [
      { name: 'Névoa', colors: { primary: '#1d1d1f', accent: '#6b8f71', background: '#f3f3f1', text: '#1d1d1f' } },
      { name: 'Céu', colors: { primary: '#1f3a5f', accent: '#5aa9e6', background: '#eef3f8', text: '#13243b' } },
      { name: 'Pêssego', colors: { primary: '#5a2e2a', accent: '#f08a5d', background: '#fbf1ea', text: '#3a1d1a' } },
    ],
  },
  atelier: {
    id: 'atelier',
    name: 'Atelier',
    tagline: 'Tela dividida, como um catálogo de coleção',
    description: 'A marca fica fixa à esquerda enquanto as fotos passam à direita, com títulos em serifa. Bom para poucas peças com boas fotos: joias, cerâmica, roupas autorais e decoração.',
    palettes: [
      { name: 'Oliva', colors: { primary: '#2f3b2c', accent: '#c9a54b', background: '#f1f2ee', text: '#1f241c' } },
      { name: 'Vinho', colors: { primary: '#4b1d2a', accent: '#d6a99c', background: '#fbf8f7', text: '#2a1118' } },
      { name: 'Ardósia', colors: { primary: '#22303c', accent: '#9db4c6', background: '#f2f4f6', text: '#17212b' } },
    ],
  },
  mercado: {
    id: 'mercado',
    name: 'Mercado',
    tagline: 'Busca em destaque e compra rápida',
    description: 'Busca grande no topo, categorias sempre à mão e botão de adicionar direto no produto. Bom para lojas com muitos itens: papelaria, cosméticos, pet, peças e utilidades.',
    palettes: [
      { name: 'Feira', colors: { primary: '#0b7a4b', accent: '#ffc627', background: '#f4f5f2', text: '#17201b' } },
      { name: 'Oceano', colors: { primary: '#0b5cad', accent: '#ff7a1a', background: '#f3f6fa', text: '#0f1c2d' } },
      { name: 'Grafite', colors: { primary: '#1f1f1f', accent: '#ff4d5e', background: '#f5f5f5', text: '#1a1a1a' } },
    ],
  },
};

const DEFAULT_TEXTS: Record<TemplateId, AppearanceTexts> = {
  editorial: {
    announcement: '',
    heroEyebrow: 'Nova coleção',
    heroTitle: 'Feito para usar todo dia',
    heroSubtitle: 'Peças pensadas nos detalhes, para acompanhar você em qualquer lugar.',
    heroCta: 'Ver coleção',
    featuredTitle: 'Novidades',
    about: 'Cada peça é escolhida com cuidado: qualidade que dá para sentir e design que dura.',
  },
  impacto: {
    announcement: 'Frete grátis nas compras acima de R$ 299',
    heroEyebrow: 'Lançamento',
    heroTitle: 'Chegou a nova coleção',
    heroSubtitle: 'Cores novas, materiais melhores e o conforto de sempre. Garanta o seu antes que acabe.',
    heroCta: 'Comprar agora',
    featuredTitle: 'Mais vendidos',
    about: 'Produtos originais, envio rápido para todo o Brasil e troca fácil.',
  },
  vitrine: {
    announcement: '',
    heroEyebrow: 'Disponível agora',
    heroTitle: 'Escolha, combine e use',
    heroSubtitle: 'Tudo o que você procura em um só lugar, com entrega para todo o Brasil.',
    heroCta: 'Comprar agora',
    featuredTitle: 'Destaques da semana',
    about: 'Uma loja feita com carinho, do atendimento à embalagem.',
  },
  atelier: {
    announcement: '',
    heroEyebrow: 'Coleção atual',
    heroTitle: 'Peças escolhidas uma a uma',
    heroSubtitle: 'Poucas peças, bem feitas e pensadas para durar. Conheça a coleção com calma.',
    heroCta: 'Ver a coleção',
    featuredTitle: 'A coleção',
    about: 'Trabalhamos com poucas peças por vez, escolhidas pela qualidade e pelo acabamento.',
  },
  mercado: {
    announcement: 'Envio para todo o Brasil',
    heroEyebrow: 'Ofertas da semana',
    heroTitle: 'Tudo o que você precisa, num lugar só',
    heroSubtitle: 'Escolha, adicione à sacola e receba em casa.',
    heroCta: 'Ver ofertas',
    featuredTitle: 'Mais procurados',
    about: 'Atendimento rápido, preço justo e envio para todo o Brasil.',
  },
};

export function defaultAppearance(template: TemplateId = 'editorial'): Appearance {
  return {
    template,
    logoImageId: null,
    bannerImageId: null,
    colors: { ...TEMPLATES[template].palettes[0]!.colors },
    texts: { ...DEFAULT_TEXTS[template] },
    intro: defaultIntro(),
  };
}

/** Textos sugeridos do modelo (para trocar de modelo sem perder o que a loja escreveu). */
export const templateTexts = (template: TemplateId): AppearanceTexts => ({ ...DEFAULT_TEXTS[template] });

/** Cor no formato #rrggbb. */
export const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** Luminância relativa (WCAG) de uma cor #rrggbb. */
export function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contraste WCAG entre duas cores #rrggbb (1 a 21). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Texto legível sobre uma cor de fundo: quase preto ou branco. */
export const inkOn = (hex: string) => (contrast(hex, '#111111') >= contrast(hex, '#ffffff') ? '#111111' : '#ffffff');
