import { useState } from 'react'
import { errorText, useApp, useLoad } from '../api'
import { Message, PageHeader, PasswordField, Person } from '../ui'

export function PasswordForm({ currentLabel = 'Current password', submitLabel = 'Update password', onChanged }) {
  const { api } = useApp()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    const form = event.currentTarget
    const values = Object.fromEntries(new FormData(form))
    if (values.new_password !== values.confirm_password) {
      setError('The new passwords do not match.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const result = await api.post('auth/change-password', values)
      form.reset()
      onChanged(result.access_token)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      <PasswordField label={currentLabel} name="current_password" autoComplete="current-password" />
      <PasswordField label="New password" name="new_password" minLength="8" autoComplete="new-password" hint="At least 8 characters." />
      <PasswordField label="Confirm new password" name="confirm_password" minLength="8" autoComplete="new-password" />
      <Message>{error}</Message>
      <button className="button button-primary" disabled={saving}>{saving ? 'Updating…' : submitLabel}</button>
    </form>
  )
}

export default function AccountPage({ setToken }) {
  const { user, isStaff, notify } = useApp()
  const { data } = useLoad('students')
  const profile = isStaff ? null : data?.[0][0]
  const changed = (token) => {
    setToken(token)
    notify('Password changed. Other devices have been signed out.')
  }

  const details = [['Role', user.role], ['Email', profile?.email || user.email]]
  if (profile) {
    details.push(
      ['Register number', profile.register_number],
      ['Department', profile.department?.name],
      ['Year and section', `Year ${profile.year}, section ${profile.section}`],
    )
  }

  return (
    <>
      <PageHeader title="My account" description="Your details and sign-in password." />
      <div className="split">
        <section className="card">
          <Person name={user.name || user.username} detail={user.name && user.username} />
          <dl className="details">{details.map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value || '—'}</dd></div>)}</dl>
        </section>
        <section className="card">
          <h2>Change password</h2>
          <PasswordForm onChanged={changed} />
        </section>
      </div>
    </>
  )
}
