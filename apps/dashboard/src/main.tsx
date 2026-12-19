import '@fontsource-variable/urbanist'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { router } from './router.tsx'
import './styles/theme.css'
import './styles/app.css'
import './styles/login.css'
import './styles/forms.css'
import './styles/finance.css'
import './styles/appearance.css'
import './styles/admin.css'
import './styles/chat.css'
import './styles/social.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
