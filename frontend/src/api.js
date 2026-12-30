import axios from 'axios'
import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000'

// { api, user, isAdmin, isStaff, notify } for the signed-in person.
export const AppContext = createContext(null)
export const useApp = () => useContext(AppContext)

export function createApi(token, onExpired) {
  const api = axios.create({ baseURL: `${API_URL}/api`, headers: { Authorization: `Bearer ${token}` } })
  api.interceptors.response.use(
    (response) => response.data,
    (err) => {
      // Ignore late replies to a token that has already been replaced.
      if (err.response?.status === 401 && localStorage.getItem('token') === token) onExpired()
      return Promise.reject(err)
    },
  )
  // Reads a reply that arrives in pieces, one JSON event per line.
  api.stream = async (path, body, onEvent) => {
    let response
    try {
      response = await fetch(`${API_URL}/api/${path}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    } catch {
      throw new Error('offline')
    }
    if (!response.ok) {
      if (response.status === 401 && localStorage.getItem('token') === token) onExpired()
      throw Object.assign(new Error('failed'), { response: { status: response.status, data: await response.json().catch(() => null) } })
    }
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    let rest = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      const lines = (rest + value).split('\n')
      rest = lines.pop()
      lines.filter(Boolean).forEach((line) => onEvent(JSON.parse(line)))
    }
  }
  return api
}

export function errorText(err, fallback = 'Something went wrong. Please try again.') {
  if (!err.response) return 'Cannot reach the server. Check your connection and try again.'
  const detail = err.response.data?.detail
  if (typeof detail === 'string') return detail
  if (!Array.isArray(detail)) return fallback
  return detail.map(({ loc, msg }) => {
    const text = msg.replace('Value error, ', '')
    return loc?.length > 1 ? `${String(loc[loc.length - 1]).replace('_', ' ')}: ${text}` : text
  }).join('. ')
}

// Loads several endpoints together: const { data, error, reload } = useLoad('students', 'departments')
export function useLoad(...paths) {
  const { api } = useApp()
  const [state, setState] = useState({ data: null, error: '' })
  const key = paths.join(' ')

  const reload = useCallback(async () => {
    try {
      setState({ data: await Promise.all(key.split(' ').map((path) => api.get(path))), error: '' })
    } catch (err) {
      setState((current) => ({ ...current, error: errorText(err) }))
    }
  }, [api, key])

  useEffect(() => { reload() }, [reload])
  return { ...state, reload }
}

// Handles a one-time request from the page that linked here, such as { add: true } or { query: 'Maya' }.
// It is then cleared, so refreshing the page does not repeat it.
export function useArrival(handle) {
  const { state, pathname } = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    if (!state?.arrival) return
    handle(state.arrival)
    navigate(pathname, { replace: true })
  }, [state])
}

export const byId = (rows) => Object.fromEntries(rows.map((row) => [row.id, row]))

// YYYY-MM-DD in the viewer's own time zone.
export const today = () => new Date().toLocaleDateString('en-CA')

export const formatDate = (day) =>
  new Date(`${day}T00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

export const percent = (mark) => (mark.total > 0 ? Math.round((mark.score / mark.total) * 100) : null)
