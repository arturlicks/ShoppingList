import type { ComponentType } from 'react'
import { createBrowserRouter, Navigate, Outlet, RouterProvider, useParams } from 'react-router'
import { UpdatePrompt } from './components/UpdatePrompt'
import { AuthProvider } from './hooks/useAuth'
import { isConfigured } from './lib/supabase'
import { AuthPage } from './pages/AuthPage'
import { Join } from './pages/Join'
import { ListDetail } from './pages/ListDetail'
import { Lists } from './pages/Lists'
import { ListSettings } from './pages/ListSettings'
import { RequireAuth } from './pages/RequireAuth'
import { Settings } from './pages/Settings'
import { SetupNeeded } from './pages/SetupNeeded'

function Protected() {
  return (
    <RequireAuth>
      <Outlet />
    </RequireAuth>
  )
}

/** Remount a page when the list id changes, so its state starts fresh. */
function keyedById(Page: ComponentType) {
  return function KeyedPage() {
    const { id } = useParams()
    return <Page key={id} />
  }
}
const ListDetailPage = keyedById(ListDetail)
const ListSettingsPage = keyedById(ListSettings)

const router = createBrowserRouter(
  [
    { path: '/sign-in', element: <AuthPage mode="sign-in" /> },
    { path: '/sign-up', element: <AuthPage mode="sign-up" /> },
    {
      element: <Protected />,
      children: [
        { path: '/', element: <Lists /> },
        { path: '/list/:id', element: <ListDetailPage /> },
        { path: '/list/:id/settings', element: <ListSettingsPage /> },
        { path: '/join/:code', element: <Join /> },
        { path: '/settings', element: <Settings /> },
      ],
    },
    { path: '*', element: <Navigate to="/" replace /> },
  ],
  { basename: import.meta.env.BASE_URL.replace(/\/$/, '') || '/' },
)

export default function App() {
  if (!isConfigured) return <SetupNeeded />
  return (
    <AuthProvider>
      <RouterProvider router={router} />
      <UpdatePrompt />
    </AuthProvider>
  )
}
