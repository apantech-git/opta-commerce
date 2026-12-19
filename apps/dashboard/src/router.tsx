import { createBrowserRouter, type LoaderFunctionArgs, redirect } from 'react-router'
import { AppLayout } from './components/AppLayout.tsx'
import { ensureSession, isPlatform } from './lib/auth.ts'
import { AdminLayout } from './components/AdminLayout.tsx'
import { AdminHome } from './pages/admin/AdminHome.tsx'
import { AdminReports } from './pages/admin/AdminReports.tsx'
import { Messages } from './pages/Messages.tsx'
import { AdminStore } from './pages/admin/AdminStore.tsx'
import { AdminStores } from './pages/admin/AdminStores.tsx'
import { nav } from './nav.ts'
import { Home } from './pages/Home.tsx'
import { Account } from './pages/Account.tsx'
import { Coupons } from './pages/Coupons.tsx'
import { Finance } from './pages/Finance.tsx'
import { AppearancePage } from './pages/Appearance.tsx'
import { PartnerDetail } from './pages/Partners.tsx'
import { CustomerDetail } from './pages/CustomerDetail.tsx'
import { Customers } from './pages/Customers.tsx'
import { OrderDetail } from './pages/OrderDetail.tsx'
import { Orders } from './pages/Orders.tsx'
import { SubscriptionDetail } from './pages/SubscriptionDetail.tsx'
import { Subscriptions } from './pages/Subscriptions.tsx'
import { Login } from './pages/Login.tsx'
import { ProductEdit } from './pages/ProductEdit.tsx'
import { Products } from './pages/Products.tsx'
import { Stock } from './pages/Stock.tsx'
import { Settings } from './pages/Settings.tsx'
import { Help } from './pages/Help.tsx'
import { Social } from './pages/Social.tsx'
import { Soon } from './pages/Soon.tsx'

/** Área logada da loja: sem sessão, vai para o login e volta para cá depois. A equipe da Opta vai para a administração. */
async function requireSession({ request }: LoaderFunctionArgs) {
  const session = await ensureSession()
  if (isPlatform(session)) return redirect('/admin')
  if (session) return null
  const { pathname, search } = new URL(request.url)
  const back = pathname === '/' ? '' : `?volta=${encodeURIComponent(pathname + search)}`
  return redirect(`/entrar${back}`)
}

/** Administração da plataforma: só a equipe da Opta. Quem é de uma loja volta para ela. */
async function requirePlatform({ request }: LoaderFunctionArgs) {
  const session = await ensureSession()
  if (isPlatform(session)) return null
  if (session) return redirect('/')
  const { pathname, search } = new URL(request.url)
  return redirect(`/entrar?volta=${encodeURIComponent(pathname + search)}`)
}

/** Quem já está logado não precisa ver o login de novo. */
async function guestOnly() {
  const session = await ensureSession()
  return session ? redirect(isPlatform(session) ? '/admin' : '/') : null
}

/** Enquanto a sessão é reaberta pelo cookie (instantes), a tela fica só no fundo do tema. */
const booting = <div aria-busy="true" />

export const router = createBrowserRouter([
  { path: '/entrar', element: <Login />, loader: guestOnly, hydrateFallbackElement: booting },
  {
    path: '/admin',
    element: <AdminLayout />,
    loader: requirePlatform,
    hydrateFallbackElement: booting,
    children: [
      { index: true, element: <AdminHome /> },
      { path: 'lojas', element: <AdminStores /> },
      { path: 'lojas/:id', element: <AdminStore /> },
      { path: 'relatorios', element: <AdminReports /> },
      { path: 'mensagens', element: <Messages admin /> },
      { path: 'mensagens/:id', element: <Messages admin /> },
      { path: 'conta', element: <Account /> },
    ],
  },
  {
    path: '/',
    element: <AppLayout />,
    loader: requireSession,
    hydrateFallbackElement: booting,
    children: [
      { index: true, element: <Home /> },
      { path: 'produtos', element: <Products /> },
      { path: 'produtos/novo', element: <ProductEdit /> },
      { path: 'produtos/:id', element: <ProductEdit /> },
      { path: 'estoque', element: <Stock /> },
      { path: 'pedidos', element: <Orders /> },
      { path: 'pedidos/:id', element: <OrderDetail /> },
      { path: 'assinaturas', element: <Subscriptions /> },
      { path: 'assinaturas/:id', element: <SubscriptionDetail /> },
      { path: 'clientes', element: <Customers /> },
      { path: 'clientes/:id', element: <CustomerDetail /> },
      { path: 'mensagens', element: <Messages /> },
      { path: 'mensagens/:id', element: <Messages /> },
      { path: 'cupons', element: <Coupons /> },
      { path: 'cupons/parceiros/:id', element: <PartnerDetail /> },
      { path: 'financeiro', element: <Finance /> },
      { path: 'aparencia', element: <AppearancePage /> },
      { path: 'redes-sociais', element: <Social /> },
      { path: 'conta', element: <Account /> },
      { path: 'configuracoes', element: <Settings /> },
      { path: 'ajuda', element: <Help /> },
      ...nav
        .filter((item) => item.soon)
        .map((item) => ({ path: item.to.slice(1), element: <Soon item={item} /> })),
    ],
  },
])
