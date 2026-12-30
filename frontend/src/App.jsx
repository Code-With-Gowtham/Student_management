import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { AppContext, createApi } from './api'
import { Avatar, Icon } from './ui'
import CommandMenu from './CommandMenu'
import AccountPage from './pages/AccountPage'
import AssistantPage from './pages/AssistantPage'
import AttendancePage from './pages/AttendancePage'
import CoursesPage from './pages/CoursesPage'
import DashboardPage from './pages/DashboardPage'
import LandingPage from './pages/LandingPage'
import LoginPage from './pages/LoginPage'
import MarksPage from './pages/MarksPage'
import NewPasswordPage from './pages/NewPasswordPage'
import ReportPage from './pages/ReportPage'
import RiskPage from './pages/RiskPage'
import { FacultyPage, StudentsPage } from './pages/PeoplePages'

const Brand = () => <Link className="brand" to="/"><span className="brand-mark" aria-hidden="true">VE</span>Vertex Engineering</Link>

export default function App() {
  const [token, setTokenState] = useState(localStorage.getItem('token') || '')
  const [user, setUserState] = useState(JSON.parse(localStorage.getItem('user') || 'null'))
  const [notice, setNotice] = useState('')
  const [toast, setToast] = useState(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [searching, setSearching] = useState(false)
  const [chat, setChat] = useState([])
  const accountMenu = useRef(null)
  const [theme, setTheme] = useState(document.documentElement.dataset.theme) // chosen in index.html before the page paints
  const navigate = useNavigate()
  const { pathname } = useLocation()

  // Stored immediately, so a late reply to the old token is recognised as stale.
  const setToken = useCallback((value) => {
    localStorage.setItem('token', value)
    setTokenState(value)
  }, [])
  const setUser = useCallback((value) => {
    localStorage.setItem('user', JSON.stringify(value))
    setUserState(value)
  }, [])

  const logout = useCallback((message = '') => {
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    setTokenState('')
    setUserState(null)
    setToast(null)
    setSearching(false)
    setChat([])
    setNotice(message)
    navigate('/login')
  }, [navigate])

  const api = useMemo(() => createApi(token, () => logout('Your session has ended. Please sign in again.')), [token, logout])

  useEffect(() => {
    // A 401 is handled in createApi. Any other failure keeps the person signed in.
    if (token) api.get('me').then(setUser).catch(() => {})
  }, [api, token, setUser])

  useEffect(() => {
    setMenuOpen(false)
    window.scrollTo(0, 0)
  }, [pathname])

  useEffect(() => {
    if (!toast) return undefined
    const timer = setTimeout(() => setToast(null), 5000)
    return () => clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    if (!menuOpen) return undefined
    const onKey = (event) => { if (event.key === 'Escape') setMenuOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuOpen])

  const signedIn = Boolean(token && user)
  useEffect(() => {
    if (!signedIn) return undefined
    const onKey = (event) => {
      if (event.key.toLowerCase() !== 'k' || !(event.ctrlKey || event.metaKey)) return
      event.preventDefault()
      if (!document.querySelector('dialog[open]') && !user.must_change_password) setSearching(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [signedIn, user])

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    localStorage.setItem('theme', next)
    setTheme(next)
  }

  const isAdmin = user?.role === 'admin'
  const isStaff = isAdmin || user?.role === 'faculty'
  const context = useMemo(
    () => ({ api, user, isAdmin, isStaff, notify: (text) => setToast({ text }) }),
    [api, user, isAdmin, isStaff],
  )

  if (!signedIn) {
    const signIn = (result) => {
      setNotice('')
      setUser(result.user)
      setToken(result.access_token)
      navigate('/')
    }
    return (
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage notice={notice} onSignIn={signIn} />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    )
  }

  if (user.must_change_password) {
    return (
      <AppContext.Provider value={context}>
        <NewPasswordPage setToken={setToken} onDone={() => setUser({ ...user, must_change_password: false })} onSignOut={() => logout()} />
      </AppContext.Provider>
    )
  }

  const groups = [
    ['', [{ to: '/', icon: 'home', label: 'Overview' }, { to: '/assistant', icon: 'assistant', label: 'Ask AI' }]],
    ['Academics', [
      { to: '/attendance', icon: 'attendance', label: isStaff ? 'Attendance' : 'My attendance' },
      { to: '/marks', icon: 'marks', label: isStaff ? 'Marks' : 'My marks' },
      isStaff && { to: '/risk', icon: 'alert', label: 'Student risk' },
      user.student_id && { to: '/report', icon: 'report', label: 'Report card' },
      { to: '/courses', icon: 'courses', label: 'Courses' },
    ].filter(Boolean)],
    ['People', [
      isStaff && { to: '/students', icon: 'students', label: 'Students' },
      { to: '/faculty', icon: 'faculty', label: 'Faculty' },
    ].filter(Boolean)],
  ]
  const name = user.name || user.username
  const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'

  return (
    <AppContext.Provider value={context}>
      <a className="skip-link" href="#main">Skip to content</a>
      <div className="workspace">
        {menuOpen && <div className="backdrop" onClick={() => setMenuOpen(false)} />}
        <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
          <Brand />
          <nav aria-label="Main">
            {groups.map(([title, links]) => (
              <div key={title} role="group" aria-label={title || undefined}>
                {title && <p aria-hidden="true">{title}</p>}
                {links.map(({ to, icon, label }) => <NavLink key={to} to={to} end={to === '/'} onClick={() => setMenuOpen(false)}><Icon name={icon} />{label}</NavLink>)}
              </div>
            ))}
          </nav>
        </aside>
        <div className="content">
          <div className="topbar">
            <button className="icon-button menu-button" onClick={() => setMenuOpen(!menuOpen)} aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen}><Icon name={menuOpen ? 'close' : 'menu'} /></button>
            <button className="search-button" onClick={() => setSearching(true)}><Icon name="search" /><span>Search or jump to…</span><kbd>{shortcut}</kbd></button>
            <button className="account-button" popovertarget="account-menu" aria-label={`Account menu for ${name}`}><Avatar name={name} /></button>
          </div>
          <div id="account-menu" ref={accountMenu} popover="auto" className="account-menu">
            <div className="account-name"><strong>{name}</strong><small>{user.role[0].toUpperCase() + user.role.slice(1)}</small></div>
            <Link to="/account" onClick={() => accountMenu.current.hidePopover()}><Icon name="account" />My account</Link>
            <button onClick={toggleTheme}><Icon name={theme === 'dark' ? 'sun' : 'moon'} />{theme === 'dark' ? 'Light mode' : 'Dark mode'}</button>
            <button onClick={() => logout()}><Icon name="signout" />Sign out</button>
          </div>
          <main id="main" tabIndex="-1">
            <Routes>
              <Route path="/" element={<DashboardPage />} />
              {isStaff && <Route path="/students" element={<StudentsPage />} />}
              {isStaff && <Route path="/students/:id/report" element={<ReportPage />} />}
              {isStaff && <Route path="/risk" element={<RiskPage />} />}
              {user.student_id && <Route path="/report" element={<ReportPage />} />}
              <Route path="/assistant" element={<AssistantPage chat={chat} setChat={setChat} />} />
              <Route path="/faculty" element={<FacultyPage />} />
              <Route path="/courses" element={<CoursesPage />} />
              <Route path="/attendance" element={<AttendancePage />} />
              <Route path="/marks" element={<MarksPage />} />
              <Route path="/account" element={<AccountPage setToken={setToken} />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
      </div>
      {searching && <CommandMenu pages={groups.flatMap(([, links]) => links)} onClose={() => setSearching(false)} />}
      <div className="toast-region" role="status">{toast && <div className="toast">{toast.text}</div>}</div>
    </AppContext.Provider>
  )
}
