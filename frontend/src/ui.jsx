import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { errorText, today } from './api'
import { downloadCsv } from './csv'

const ICONS = {
  home: 'M3 11l9-8 9 8M5 9.5V21h5v-6h4v6h5V9.5',
  students: 'M2 9l10-5 10 5-10 5zM6 11.5V17c3.5 2.7 8.5 2.7 12 0v-5.5M22 9v6',
  faculty: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-4 3-6.5 7-6.5s7 2.5 7 6.5M16 3.5a4 4 0 010 7M18.5 15c2.2 1 3.5 3 3.5 6',
  courses: 'M4 4.5A2.5 2.5 0 016.5 2H20v20H6.5A2.5 2.5 0 014 19.5zM4 19.5A2.5 2.5 0 016.5 17H20',
  attendance: 'M4 5h16v16H4zM4 10h16M8 2.5V6M16 2.5V6M8.5 15.5l2.5 2.5 4.5-4.5',
  marks: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM16 16l5 5',
  assistant: 'M4 4h16v12h-8l-5 4.5V16H4zM8.5 10h.1M12 10h.1M15.5 10h.1',
  send: 'M4 12L20 4l-5 16-3.5-6.5zM11.5 13.5L20 4',
  report: 'M6 2.5h9l4 4v15H6zM14.5 2.5V7H19M9 12h7M9 16h7',
  menu: 'M3 6h18M3 12h18M3 18h18',
  close: 'M5 5l14 14M19 5L5 19',
  moon: 'M20 14.5A8.5 8.5 0 019.5 4 8.5 8.5 0 1020 14.5z',
  sun: 'M12 16.5a4.5 4.5 0 100-9 4.5 4.5 0 000 9zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M19 5l-1.4 1.4M6.4 17.6L5 19',
  account: 'M12 12a4.5 4.5 0 100-9 4.5 4.5 0 000 9zM3.5 21c0-4 3.8-6.5 8.5-6.5s8.5 2.5 8.5 6.5',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  alert: 'M12 3.5L22 20.5H2zM12 10v4.5M12 17.4v.1',
  phone: 'M7 2.5h10v19H7zM11 18.5h2',
  lock: 'M5 11h14v10H5zM8 11V7.5a4 4 0 018 0V11',
  download: 'M12 3v12M7 10.5l5 5 5-5M4 20.5h16',
  signout: 'M10 4H4v16h6M15 8l4 4-4 4M19 12H9',
}

export const Icon = ({ name }) => (
  <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[name]} /></svg>
)

export const Avatar = ({ name }) => (
  <span className="avatar" aria-hidden="true">
    {name.trim().replace(/^(dr|prof|mr|mrs|ms)\.?\s+/i, '').split(/[\s_]+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}
  </span>
)

export const Person = ({ name, detail }) => (
  <span className="person"><Avatar name={name} /><span><strong>{name}</strong>{detail && <small>{detail}</small>}</span></span>
)

export const Status = ({ value }) => <span className={`status status-${value.toLowerCase()}`}>{value}</span>

export function PageHeader({ title, description, children }) {
  useEffect(() => { document.title = `${title} · Vertex Engineering` }, [title])
  return (
    <header className="page-header">
      <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
      {children && <div className="page-actions">{children}</div>}
    </header>
  )
}

export const Loading = () => (
  <div className="card skeleton" role="status"><span className="sr-only">Loading</span><i /><i /><i /><i /></div>
)

export const LoadError = ({ error, onRetry }) => (
  <div className="card empty" role="alert"><strong>This page could not load</strong><p>{error}</p><button className="button" onClick={onRetry}>Try again</button></div>
)

export const Message = ({ type = 'error', children }) => (
  children ? <p className={`message message-${type}`} role={type === 'error' ? 'alert' : 'status'}>{children}</p> : null
)

export const Field = ({ label, hint, children }) => (
  <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
)

export const DepartmentOptions = ({ departments }) => departments.map((department) => (
  <option key={department.id} value={department.id}>{department.code} · {department.name}</option>
))

export function PasswordField({ label, hint, ...input }) {
  const [visible, setVisible] = useState(false)
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="password-input">
        <input id={id} type={visible ? 'text' : 'password'} required {...input} />
        <button type="button" onClick={() => setVisible(!visible)} aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}>{visible ? 'Hide' : 'Show'}</button>
      </div>
      {hint && <small>{hint}</small>}
    </div>
  )
}

export function Modal({ title, description, onClose, children }) {
  const ref = useRef(null)
  const id = useId()
  // A layout effect closes the dialog before it leaves the page, so focus returns to the button that opened it.
  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog.open) dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} className="modal" aria-labelledby={id} onCancel={(event) => { event.preventDefault(); onClose() }}>
      <header>
        <div><h2 id={id}>{title}</h2>{description && <p>{description}</p>}</div>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
      </header>
      {children}
    </dialog>
  )
}

// onSubmit receives the form values and the form element. Throwing shows the error in the dialog.
export function FormModal({ title, description, submitLabel, cancelLabel = 'Cancel', danger, message, onSubmit, onClose, children }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event) => {
    event.preventDefault()
    const form = event.currentTarget
    setSaving(true)
    setError('')
    try {
      await onSubmit(Object.fromEntries(new FormData(form)), form)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title={title} description={description} onClose={onClose}>
      <form onSubmit={submit}>
        {children && <div className="form-grid">{children}</div>}
        <Message>{error}</Message>
        {!error && !saving && <Message type="success">{message}</Message>}
        <footer>
          <button type="button" className="button" onClick={onClose}>{cancelLabel}</button>
          <button className={`button ${danger ? 'button-danger' : 'button-primary'}`} disabled={saving}>{saving ? 'Please wait…' : submitLabel}</button>
        </footer>
      </form>
    </Modal>
  )
}

export function CredentialsModal({ name, account, onClose }) {
  const [copied, setCopied] = useState('')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`Username: ${account.username}\nTemporary password: ${account.temporary_password}`)
      setCopied('Copied')
    } catch {
      setCopied('Copy failed. Select the text instead.')
    }
  }
  return (
    <Modal title={`Sign-in details for ${name}`} description="Share these privately. The password will not be shown again." onClose={onClose}>
      <dl className="credentials">
        <dt>Username</dt><dd>{account.username}</dd>
        <dt>Temporary password</dt><dd>{account.temporary_password}</dd>
      </dl>
      <p className="hint">They should change it under My account after signing in.</p>
      <footer>
        <span role="status">{copied}</span>
        <button className="button" onClick={copy}>Copy both</button>
        <button className="button button-primary" onClick={onClose}>Done</button>
      </footer>
    </Modal>
  )
}

const PAGE_SIZE = 25

const cellText = (column, row) => String(column.text ? column.text(row) : column.render(row))

// columns: [{ label, render(row), text(row), sort(row), action }]
//   text is needed when render returns markup; sort when the text does not sort naturally; action marks a column of buttons.
// searchText(row) returns the text that search looks through. exportName adds a CSV download of the rows shown.
export function DataTable({ label, initialQuery = '', exportName, columns, rows, searchText, searchLabel, emptyTitle, emptyText, children }) {
  const [query, setQuery] = useState(initialQuery)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [order, setOrder] = useState(null)
  const wanted = query.trim().toLowerCase()
  let found = wanted ? rows.filter((row) => searchText(row).toLowerCase().includes(wanted)) : rows
  const sorted = order && columns.find((column) => column.label === order.label)
  if (sorted) {
    const value = sorted.sort || ((row) => cellText(sorted, row))
    const compare = (a, b) => (typeof a === 'number' ? a - b : a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
    found = [...found].sort((a, b) => compare(value(a), value(b)) * (order.down ? -1 : 1))
  }
  const exportRows = () => {
    const shown = columns.filter((column) => !column.action)
    downloadCsv(`${exportName}-${today()}`, [shown.map((column) => column.label), ...found.map((row) => shown.map((column) => cellText(column, row)))])
  }
  const sortBy = (column) => setOrder({ label: column.label, down: order?.label === column.label && !order.down })

  return (
    <section className="card table-card">
      <div className="toolbar">
        <label className="search">
          <Icon name="search" /><span className="sr-only">{searchLabel}</span>
          <input type="search" value={query} placeholder={searchLabel} onChange={(event) => { setQuery(event.target.value); setLimit(PAGE_SIZE) }} />
        </label>
        {children}
        <span className="count" role="status">{found.length} {found.length === 1 ? 'result' : 'results'}</span>
        {exportName && <button className="button" disabled={found.length === 0} onClick={exportRows}>Export CSV</button>}
      </div>
      {found.length === 0 ? (
        <div className="empty">
          <strong>{wanted ? `Nothing matches “${query.trim()}”` : emptyTitle}</strong>
          <p>{wanted ? 'Check the spelling or try a shorter search.' : emptyText}</p>
        </div>
      ) : (
        <table aria-label={label}>
          <thead><tr>{columns.map((column) => (
            <th key={column.label} scope="col" aria-sort={order?.label === column.label ? (order.down ? 'descending' : 'ascending') : undefined}>
              {column.action ? column.label : <button onClick={() => sortBy(column)}>{column.label}</button>}
            </th>
          ))}</tr></thead>
          <tbody>
            {found.slice(0, limit).map((row) => (
              <tr key={row.id}>{columns.map((column) => <td key={column.label} data-label={column.label}>{column.render(row)}</td>)}</tr>
            ))}
          </tbody>
        </table>
      )}
      {found.length > limit && <button className="button show-more" onClick={() => setLimit(limit + PAGE_SIZE)}>Show more ({found.length - limit} left)</button>}
    </section>
  )
}
