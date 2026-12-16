import { createBrowserRouter, type LoaderFunctionArgs, redirect } from 'react-router'
import { AppLayout } from './components/AppLayout.tsx'
import { ensureSession } from './lib/auth.ts'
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
import { Login } from './pages/Login.tsx'
import { ProductEdit } from './pages/ProductEdit.tsx'
import { Products } from './pages/Products.tsx'
import { Stock } from './pages/Stock.tsx'
import { Settings } from './pages/Settings.tsx'
import { Help } from './pages/Help.tsx'
import { Soon } from './pages/Soon.tsx'

/** Área logada: sem sessão, vai para o login e volta para cá depois. */
async function requireSession({ request }: LoaderFunctionArgs) {
  if (await ensureSession()) return null
  const { pathname, search } = new URL(request.url)
  const back = pathname === '/' ? '' : `?volta=${encodeURIComponent(pathname + search)}`
  return redirect(`/entrar${back}`)
}

/** Quem já está logado não precisa ver o login de novo. */
async function guestOnly() {
  return (await ensureSession()) ? redirect('/') : null
}

/** Enquanto a sessão é reaberta pelo cookie (instantes), a tela fica só no fundo do tema. */
const booting = <div aria-busy="true" />

export const router = createBrowserRouter([
  { path: '/entrar', element: <Login />, loader: guestOnly, hydrateFallbackElement: booting },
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
      { path: 'clientes', element: <Customers /> },
      { path: 'clientes/:id', element: <CustomerDetail /> },
      { path: 'cupons', element: <Coupons /> },
      { path: 'cupons/parceiros/:id', element: <PartnerDetail /> },
      { path: 'financeiro', element: <Finance /> },
      { path: 'aparencia', element: <AppearancePage /> },
      { path: 'conta', element: <Account /> },
      { path: 'configuracoes', element: <Settings /> },
      { path: 'ajuda', element: <Help /> },
      ...nav
        .filter((item) => item.soon)
        .map((item) => ({ path: item.to.slice(1), element: <Soon item={item} /> })),
    ],
  },
])
