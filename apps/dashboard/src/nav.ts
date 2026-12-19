import type { IconName } from './components/Icon.tsx'

export type NavItem = {
  to: string
  label: string
  icon: IconName
  badge?: string
  tag?: string
  /** Só o dono da loja vê (financeiro, configurações). */
  owner?: boolean
  /** Texto do estado vazio enquanto a tela não existe (sem ele, a rota é uma página de verdade). */
  soon?: string
}

/** Administração da plataforma (equipe da Opta). */
export const adminNav: NavItem[] = [
  { to: '/admin', label: 'Visão geral', icon: 'home' },
  { to: '/admin/lojas', label: 'Lojas parceiras', icon: 'store' },
  { to: '/admin/mensagens', label: 'Mensagens', icon: 'chat' },
  { to: '/admin/relatorios', label: 'Relatórios', icon: 'download' },
]

export const nav: NavItem[] = [
  { to: '/', label: 'Início', icon: 'home' },
  { to: '/pedidos', label: 'Pedidos', icon: 'bag' },
  { to: '/assinaturas', label: 'Assinaturas', icon: 'repeat' },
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
  { to: '/mensagens', label: 'Mensagens', icon: 'chat' },
  { to: '/cupons', label: 'Cupons', icon: 'percent' },
  { to: '/financeiro', label: 'Financeiro', icon: 'money', owner: true },
  {
    to: '/aparencia',
    label: 'Aparência da loja',
    icon: 'store',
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
    owner: true,
  },
]
