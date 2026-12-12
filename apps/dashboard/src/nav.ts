import type { IconName } from './components/Icon.tsx'

export type NavItem = {
  to: string
  label: string
  icon: IconName
  badge?: string
  tag?: string
  /** Só o dono da loja vê (financeiro). */
  owner?: boolean
  /** Texto do estado vazio enquanto a tela não existe (sem ele, a rota é uma página de verdade). */
  soon?: string
}

export const nav: NavItem[] = [
  { to: '/', label: 'Início', icon: 'home' },
  { to: '/pedidos', label: 'Pedidos', icon: 'bag' },
  {
    to: '/produtos',
    label: 'Produtos',
    icon: 'tag',
  },
  {
    to: '/estoque',
    label: 'Estoque',
    icon: 'box',
  },
  { to: '/clientes', label: 'Clientes', icon: 'users' },
  { to: '/cupons', label: 'Cupons', icon: 'percent' },
  { to: '/financeiro', label: 'Financeiro', icon: 'money', owner: true },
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
