import type { IconName } from './components/Icon.tsx'

export type NavItem = {
  to: string
  label: string
  icon: IconName
  badge?: string
  tag?: string
  /** Texto do estado vazio enquanto a tela não existe. */
  soon?: string
}

export const nav: NavItem[] = [
  { to: '/', label: 'Início', icon: 'home' },
  {
    to: '/pedidos',
    label: 'Pedidos',
    icon: 'bag',
    badge: '7',
    soon: 'Os pedidos chegam na semana 3, junto com o checkout Pix e cartão.',
  },
  {
    to: '/produtos',
    label: 'Produtos',
    icon: 'tag',
    soon: 'Cadastro de produtos com variações e fotos, em construção nesta semana.',
  },
  {
    to: '/estoque',
    label: 'Estoque',
    icon: 'box',
    badge: '3',
    soon: 'Saldo por variação, estoque mínimo e histórico de ajustes, em construção nesta semana.',
  },
  {
    to: '/clientes',
    label: 'Clientes',
    icon: 'users',
    soon: 'A lista de clientes nasce dos pedidos, na semana 3.',
  },
  {
    to: '/aparencia',
    label: 'Aparência da loja',
    icon: 'store',
    soon: 'Logo, cores e banner do tema da loja chegam na semana 2.',
  },
  {
    to: '/redes-sociais',
    label: 'Redes sociais',
    icon: 'at',
    tag: 'em breve',
    soon: 'Seguidores, alcance e posts do Instagram e do Facebook chegam na fase 2.',
  },
  {
    to: '/configuracoes',
    label: 'Configurações',
    icon: 'gear',
    soon: 'Dados da loja, equipe e pagamentos, em construção nesta semana.',
  },
]
