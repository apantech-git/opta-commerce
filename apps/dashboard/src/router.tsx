import { createBrowserRouter } from 'react-router'
import { AppLayout } from './components/AppLayout.tsx'
import { nav } from './nav.ts'
import { Home } from './pages/Home.tsx'
import { Login } from './pages/Login.tsx'
import { Soon } from './pages/Soon.tsx'

export const router = createBrowserRouter([
  { path: '/entrar', element: <Login /> },
  {
    path: '/',
    element: <AppLayout />,
    children: [
      { index: true, element: <Home /> },
      ...nav
        .filter((item) => item.to !== '/')
        .map((item) => ({ path: item.to.slice(1), element: <Soon item={item} /> })),
    ],
  },
])
