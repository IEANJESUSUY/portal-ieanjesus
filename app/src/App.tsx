import { useCallback, useEffect, useState } from 'react'
import { Splash, splashMode } from './components/Splash'
import { useLocation, useNavigate } from 'react-router-dom'
import { Header } from './components/Header'
import { HelpChat } from './components/HelpChat'
import { Sidebar } from './components/Sidebar'
import CRM from './CRM'
import { cloudSignOut } from './cloud'
import { InstallPrompt } from './components/InstallPrompt'
import { OfflineBanner } from './components/OfflineBanner'
import { roleOf, setActiveRole } from './roles'

export type Workspace = {
  id: string
  type: string
  name: string
  role?: string
  parentChurchId?: string
  committeeKey?: string
}

export type DemoUser = {
  username: string
  displayName: string
  spaces: Workspace[]
}

export default function App() {
  const [menuOpen, setMenuOpen] = useState(false)
  const [introVisible, setIntroVisible] = useState(true)
  const [introMode] = useState(splashMode)
  const hideIntro = useCallback(() => setIntroVisible(false), [])
  const location = useLocation()
  const navigate = useNavigate()
  useEffect(() => { setMenuOpen(false) }, [location.pathname])

  // Estado de usuario y espacio activo
  const [currentUser, setCurrentUser] = useState<DemoUser | null>(() => {
    try {
      const saved = sessionStorage.getItem('pn_official_user')
      return saved ? JSON.parse(saved) : null
    } catch {
      return null
    }
  })

  const [currentWorkspace, setCurrentWorkspace] = useState<Workspace | null>(() => {
    try {
      const saved = sessionStorage.getItem('pn_official_workspace')
      return saved ? JSON.parse(saved) : null
    } catch {
      return null
    }
  })

  const [showWorkspacePicker, setShowWorkspacePicker] = useState(false)

  const handleSelectUser = (user: DemoUser | null) => {
    navigate('/')
    setCurrentUser(user)
    if (user) {
      try { sessionStorage.setItem('pn_official_user', JSON.stringify(user)) } catch {}
      if (user.spaces.length === 1) {
        setCurrentWorkspace(user.spaces[0])
        try { sessionStorage.setItem('pn_official_workspace', JSON.stringify(user.spaces[0])) } catch {}
        setShowWorkspacePicker(false)
      } else {
        setShowWorkspacePicker(true)
      }
    } else {
      try {
        sessionStorage.removeItem('pn_official_user')
        sessionStorage.removeItem('pn_official_workspace')
      } catch {}
      setCurrentWorkspace(null)
      setShowWorkspacePicker(false)
    }
  }

  const handleSelectWorkspace = (ws: Workspace) => {
    navigate('/')
    setCurrentWorkspace(ws)
    try { sessionStorage.setItem('pn_official_workspace', JSON.stringify(ws)) } catch {}
    setShowWorkspacePicker(false)
  }

  const handleLogout = () => {
    // Con base central, salir también cierra la sesión del usuario en este dispositivo.
    if (currentUser && (currentUser as any).cloud) void cloudSignOut()
    handleSelectUser(null)
  }

  setActiveRole(roleOf(currentWorkspace))

  if (introVisible) return <Splash mode={introMode} onDone={hideIntro} />

  // Si no hay usuario autenticado, renderizar la pantalla de bienvenida y acceso limpia
  if (!currentUser) {
    return (
      <>
        <CRM
          currentUser={null}
          currentWorkspace={null}
          onSelectUser={handleSelectUser}
          onSelectWorkspace={handleSelectWorkspace}
          showWorkspacePicker={false}
          onCloseWorkspacePicker={() => setShowWorkspacePicker(false)}
          onOpenWorkspacePicker={() => setShowWorkspacePicker(true)}
          onLogout={handleLogout}
        />
        <HelpChat />
      </>
    )
  }

  return (
    <div className={`app-shell${menuOpen ? ' menu-open' : ''}`}>
      <div className="mobile-scrim" onClick={() => setMenuOpen(false)} />
      <Sidebar
        workspace={currentWorkspace}
        user={currentUser}
        onSwitchWorkspace={() => setShowWorkspacePicker(true)}
        onOpenMenu={() => setMenuOpen(true)}
        onLogout={handleLogout}
      />
      <section className="workspace">
        <Header
          onMenu={() => setMenuOpen(open => !open)}
          workspace={currentWorkspace}
          user={currentUser}
          onSwitchWorkspace={() => setShowWorkspacePicker(true)}
          onLogout={handleLogout}
        />
        <OfflineBanner />
        <CRM
          currentUser={currentUser}
          currentWorkspace={currentWorkspace}
          onSelectUser={handleSelectUser}
          onSelectWorkspace={handleSelectWorkspace}
          showWorkspacePicker={showWorkspacePicker}
          onCloseWorkspacePicker={() => setShowWorkspacePicker(false)}
          onOpenWorkspacePicker={() => setShowWorkspacePicker(true)}
          onLogout={handleLogout}
        />
        <HelpChat
          workspaceName={currentWorkspace?.name || 'Administración Nacional'}
          local={['church', 'preaching_place'].includes(currentWorkspace?.type || '')}
        />
        <InstallPrompt />
      </section>
    </div>
  )
}
