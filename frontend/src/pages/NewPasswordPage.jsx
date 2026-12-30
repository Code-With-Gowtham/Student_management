import { useEffect } from 'react'
import { useApp } from '../api'
import { PasswordForm } from './AccountPage'

// The first screen after signing in with a temporary password.
export default function NewPasswordPage({ setToken, onDone, onSignOut }) {
  const { user } = useApp()
  useEffect(() => { document.title = 'Choose your password · Vertex Engineering' }, [])
  return (
    <main className="login-form first-password">
      <section>
        <h1>Choose your own password</h1>
        <p className="hint">Hello {user.name || user.username}. Your temporary password worked. Replace it now to continue.</p>
        <PasswordForm currentLabel="Temporary password" submitLabel="Save and continue" onChanged={(token) => { setToken(token); onDone() }} />
        <button className="button" onClick={onSignOut}>Sign out</button>
      </section>
    </main>
  )
}
