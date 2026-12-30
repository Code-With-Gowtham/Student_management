import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import axios from 'axios'
import { API_URL, errorText } from '../api'
import { Field, Message, PasswordField } from '../ui'

const COLUMNS = [150, 206, 262, 318, 374, 430]
const VERTICES = [[290, 34], [262, 78], [318, 78], [290, 112], [120, 178], [460, 178], [120, 316], [460, 316], [30, 214], [550, 214], [84, 352], [496, 352]]

// The college drawn as a blueprint, with a dot on each vertex.
const Campus = () => (
  <svg className="campus" viewBox="0 0 580 400" fill="none" aria-hidden="true">
    <g className="campus-lines">
      {/* Clock tower */}
      <path pathLength="1" d="M262 126V78L290 34L318 78V126M262 78H318M290 34V14M290 14H308V24H290" />
      <circle pathLength="1" cx="290" cy="98" r="11" /><path pathLength="1" d="M290 91V98H296" />
      {/* Roof and beam */}
      <path pathLength="1" d="M120 178L290 112L460 178ZM112 178H468V194H112ZM152 172L290 119L428 172Z" />
      {/* Columns */}
      {COLUMNS.map((x) => <path key={x} pathLength="1" d={`M${x - 8} 194H${x + 8}M${x - 5} 194V310M${x + 5} 194V310M${x - 8} 310H${x + 8}`} />)}
      {/* Door and windows */}
      <path pathLength="1" d="M274 310V246A16 16 0 01306 246V310M290 230V310" />
      {[178, 234, 346, 402].map((x) => <path key={x} pathLength="1" d={`M${x - 11} 220H${x + 11}V270H${x - 11}ZM${x} 220V270M${x - 11} 245H${x + 11}`} />)}
      {/* Wings */}
      <path pathLength="1" d="M112 214H30V316H112M468 214H550V316H468" />
      {[50, 84, 488, 522].map((x) => <path key={x} pathLength="1" d={`M${x} 232H${x + 16}V256H${x}ZM${x} 274H${x + 16}V298H${x}Z`} />)}
      {/* Steps and ground */}
      <path pathLength="1" d="M120 316H460M108 328H472M96 340H484M84 352H496M10 352H570" />
    </g>
    <path className="campus-measure" d="M120 376H460M120 370V382M460 370V382" />
    {VERTICES.map(([x, y]) => <circle key={`${x}-${y}`} className="campus-vertex" cx={x} cy={y} r="4.5" />)}
  </svg>
)

export default function LoginPage({ notice, onSignIn }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => { document.title = 'Sign in · Vertex Engineering' }, [])

  const submit = async (event) => {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    setError('')
    try {
      onSignIn((await axios.post(`${API_URL}/api/auth/login`, values)).data)
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <main className="login">
      <section className="login-intro">
        <Link className="brand" to="/"><span className="brand-mark" aria-hidden="true">VE</span>Vertex Engineering</Link>
        <Campus />
        <p>Attendance, marks and people for the whole college, in one place.</p>
      </section>
      <section className="login-form">
        <form onSubmit={submit}>
          <div><h1>Welcome back</h1><p className="hint">Students, faculty and administrators all sign in here.</p></div>
          {!error && <Message type="info">{notice}</Message>}
          <Field label="Username"><input name="username" required autoFocus autoComplete="username" autoCapitalize="none" spellCheck="false" /></Field>
          <PasswordField label="Password" name="password" autoComplete="current-password" />
          <Message>{error}</Message>
          <button className="button button-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          <p className="hint login-help">Need an account or a new password? Contact your college administrator.</p>
        </form>
      </section>
    </main>
  )
}
