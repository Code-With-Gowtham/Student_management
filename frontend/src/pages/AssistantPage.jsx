import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { errorText, useApp, useArrival } from '../api'
import { Icon, PageHeader } from '../ui'

const EXAMPLES = {
  student: ['What is my attendance?', 'What is my grade point average?', 'How do grades work?', 'How do I print my report card?'],
  faculty: ['Which students have low attendance?', 'Who are the top students?', 'How do I take attendance?', 'Who teaches CS101?'],
  admin: ['Which students have low attendance?', 'Who may fail the final exam?', 'How many students are there?', 'How do I import students?'],
}

const Sources = ({ sources, answer }) => (
  // The full record is shown at once for a question about one student, because the answer may leave something out.
  <details className="chat-sources" open={['person', 'own'].includes(sources[0].kind) && !answer.includes(sources[0].text)}>
    <summary>Checked {sources.length} {sources.length === 1 ? 'source' : 'sources'}</summary>
    <ul>{sources.map((source) => <li key={source.title}>{source.link ? <Link to={source.link}>{source.title}</Link> : <strong>{source.title}</strong>}<p>{source.text}</p></li>)}</ul>
  </details>
)

// The conversation lives in App, so it survives a visit to another page and is cleared at sign-out.
export default function AssistantPage({ chat, setChat }) {
  const { api, user } = useApp()
  const [question, setQuestion] = useState('')
  const input = useRef(null)
  const end = useRef(null)
  const busy = chat.some((turn) => turn.pending)

  useEffect(() => { if (chat.length) end.current?.scrollIntoView({ block: 'end' }) }, [chat])

  const ask = async (text) => {
    const asked = text.trim()
    if (!asked || busy) return
    setQuestion('')
    const id = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
    const history = chat.filter((turn) => turn.text).slice(-4).map(({ role, text: said }) => ({ role, text: said.slice(0, 2000) }))
    const change = (update) => setChat((turns) => turns.map((turn) => (turn.id === id ? { ...turn, ...update(turn) } : turn)))
    setChat((turns) => [...turns, { id: `${id}-question`, role: 'user', text: asked }, { id, role: 'assistant', text: '', sources: [], pending: true }])
    try {
      await api.stream('assistant', { question: asked, history }, (event) => {
        if (event.type === 'sources') change(() => ({ sources: event.sources }))
        if (event.type === 'text') change((turn) => ({ text: turn.text + event.text }))
        if (event.type === 'notice') change(() => ({ notice: event.text }))
      })
    } catch (err) {
      change(() => ({ notice: errorText(err) }))
    }
    change((turn) => ({ pending: false, notice: turn.notice || (turn.text ? '' : 'No answer came back. Please ask again.') }))
    input.current?.focus()
  }
  useArrival((arrival) => { if (arrival.ask) ask(arrival.ask) })

  return (
    <>
      <PageHeader title="Ask AI" description={user.role === 'student' ? 'Ask about your own records, or how to use this website.' : 'Ask about students, courses and results, or how to use this website.'}>
        {chat.length > 0 && <button className="button" disabled={busy} onClick={() => setChat([])}>New chat</button>}
      </PageHeader>
      <section className="card chat">
        {chat.length === 0 ? (
          <div className="empty">
            <strong>What would you like to know?</strong>
            <div className="chat-examples">{EXAMPLES[user.role].map((text) => <button key={text} className="button" onClick={() => ask(text)}>{text}</button>)}</div>
          </div>
        ) : (
          <ol className="chat-turns" aria-label="Conversation" aria-live="polite" aria-busy={busy}>
            {chat.map((turn) => (
              <li key={turn.id} className={`chat-${turn.role}`}>
                <span className="sr-only">{turn.role === 'user' ? 'You asked:' : 'Assistant:'}</span>
                {turn.text && <p className="chat-text">{turn.text}</p>}
                {turn.pending && !turn.text && <p className="hint">{turn.sources.length ? 'Writing an answer… The first one can take a minute or two while the model starts.' : 'Searching the records…'}</p>}
                {turn.notice && <p className="hint">{turn.notice}</p>}
                {!turn.pending && turn.notice && !turn.text && turn.sources.length > 0 && <div className="chat-match"><strong>{turn.sources[0].title}</strong><p>{turn.sources[0].text}</p></div>}
                {!turn.pending && turn.sources?.length > 0 && <Sources sources={turn.sources} answer={turn.text} />}
              </li>
            ))}
          </ol>
        )}
        <form className="chat-form" onSubmit={(event) => { event.preventDefault(); ask(question) }}>
          <input ref={input} aria-label="Your question" placeholder="Ask a question" maxLength="500" autoComplete="off" value={question} onChange={(event) => setQuestion(event.target.value)} />
          <button className="button button-primary" disabled={busy || !question.trim()}><Icon name="send" /><span className="sr-only">Ask</span></button>
        </form>
        <p className="hint chat-note" ref={end}>AI can make mistakes. Check important facts in the sources under each answer.</p>
      </section>
    </>
  )
}
