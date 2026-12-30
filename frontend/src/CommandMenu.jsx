import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp, useLoad } from './api'
import { Icon } from './ui'

const LIMIT = 6

// Quick search over pages, common tasks and records. Opened with Ctrl K or the search button.
export default function CommandMenu({ pages, onClose }) {
  const { isAdmin, isStaff } = useApp()
  const { data, error } = useLoad('faculty', 'courses', ...(isStaff ? ['students'] : []))
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const navigate = useNavigate()
  const dialog = useRef(null)
  const wanted = query.trim().toLowerCase()

  useLayoutEffect(() => {
    const element = dialog.current
    if (!element.open) element.showModal()
    return () => element.close()
  }, [])

  const tasks = [
    isStaff && { label: 'Take attendance', icon: 'attendance', to: '/attendance' },
    isStaff && { label: 'Enter marks', icon: 'marks', to: '/marks', arrival: { add: true } },
    isAdmin && { label: 'Add student', icon: 'students', to: '/students', arrival: { add: true } },
    isAdmin && { label: 'Add faculty member', icon: 'faculty', to: '/faculty', arrival: { add: true } },
    isAdmin && { label: 'Add course', icon: 'courses', to: '/courses', arrival: { add: true } },
    { label: 'Change password', icon: 'account', to: '/account' },
  ].filter(Boolean)
  const [faculty, courses, students = []] = data || [[], []]
  const records = [
    ['Students', students.map((row) => ({ label: row.name, detail: row.register_number, icon: 'students', to: '/students', arrival: { query: row.register_number } }))],
    ['Faculty', faculty.map((row) => ({ label: row.name, detail: row.designation, icon: 'faculty', to: '/faculty', arrival: { query: row.name } }))],
    ['Courses', courses.map((row) => ({ label: row.title, detail: row.code, icon: 'courses', to: '/courses', arrival: { query: row.code } }))],
  ]
  // Records appear once something is typed, so the empty menu stays short.
  let count = 0
  const matching = [['Tasks', tasks], ['Pages', pages], ...(wanted ? records : [])]
    .map(([name, items]) => [name, items.filter((item) => `${item.label} ${item.detail || ''}`.toLowerCase().includes(wanted)).slice(0, LIMIT)])
  const askAI = wanted ? [['Assistant', [{ label: `Ask AI: ${query.trim()}`, icon: 'assistant', to: '/assistant', arrival: { ask: query.trim().slice(0, 500) } }]]] : []
  const groups = [...matching, ...askAI]
    .filter(([, items]) => items.length)
    .map(([name, items]) => [name, items.map((item) => ({ ...item, index: count++ }))])
  const flat = groups.flatMap(([, items]) => items)

  useEffect(() => {
    document.getElementById(`command-${active}`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const open = (item) => {
    onClose()
    navigate(item.to, { state: item.arrival && { arrival: item.arrival } })
  }
  const onKeyDown = (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      if (flat.length) setActive((active + step + flat.length) % flat.length)
    } else if (event.key === 'Enter' && flat[active]) {
      event.preventDefault()
      open(flat[active])
    }
  }

  return (
    <dialog ref={dialog} className="command" aria-label="Search" onCancel={(event) => { event.preventDefault(); onClose() }} onClick={(event) => { if (event.target === dialog.current) onClose() }}>
      <div className="command-box">
        <label className="command-input">
          <Icon name="search" /><span className="sr-only">Search pages, tasks and people</span>
          <input
            role="combobox" aria-expanded="true" aria-controls="command-list" aria-activedescendant={flat[active] ? `command-${active}` : undefined}
            autoFocus autoComplete="off" spellCheck="false" placeholder={isStaff ? 'Search students, courses, tasks…' : 'Search courses, faculty, pages…'}
            value={query} onChange={(event) => { setQuery(event.target.value); setActive(0) }} onKeyDown={onKeyDown}
          />
          <kbd>Esc</kbd>
        </label>
        <div id="command-list" className="command-list" role="listbox" aria-label="Results">
          {groups.map(([name, items]) => (
            <div key={name} role="group" aria-label={name}>
              <p aria-hidden="true">{name}</p>
              {items.map((item) => (
                <div key={item.index} id={`command-${item.index}`} role="option" aria-selected={item.index === active} onMouseMove={() => setActive(item.index)} onClick={() => open(item)}>
                  <Icon name={item.icon} /><span>{item.label}</span>{item.detail && <small>{item.detail}</small>}
                </div>
              ))}
            </div>
          ))}
          {flat.length === 0 && <p className="command-empty" role="status">{error || (data ? `Nothing matches “${query.trim()}”` : 'Loading…')}</p>}
        </div>
      </div>
    </dialog>
  )
}
