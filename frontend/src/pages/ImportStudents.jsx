import { useState } from 'react'
import { errorText, useApp } from '../api'
import { downloadCsv, parseCsv } from '../csv'
import { Message, Modal } from '../ui'

const COLUMNS = ['name', 'register_number', 'email', 'department', 'year', 'section', 'courses']
const REQUIRED = COLUMNS.slice(0, 5)
const BATCH = 20 // small batches keep each request short, because securing a password takes time

const toRows = (text) => {
  const [heading, ...lines] = parseCsv(text)
  const names = heading.map((name) => name.trim().toLowerCase().replaceAll(' ', '_'))
  const missing = REQUIRED.filter((name) => !names.includes(name))
  if (missing.length) throw new Error(`The first row must contain these headings: ${REQUIRED.join(', ')}. Missing: ${missing.join(', ')}.`)
  const rows = lines
    .map((cells, index) => ({ line: index + 2, ...Object.fromEntries(COLUMNS.map((name) => [name, cells[names.indexOf(name)] ?? ''])) }))
    .filter((row) => COLUMNS.some((name) => row[name].trim()))
  if (!rows.length) throw new Error('This file has headings but no students.')
  if (rows.length > 1000) throw new Error('Import up to 1,000 students at a time.')
  return rows
}

export default function ImportStudents({ onClose, onImported }) {
  const { api } = useApp()
  const [rows, setRows] = useState([])
  const [problems, setProblems] = useState([])
  const [error, setError] = useState('')
  const [accounts, setAccounts] = useState([])
  const [step, setStep] = useState('choose') // choose, checking, ready, importing, done

  const choose = async (event) => {
    const file = event.target.files[0]
    if (!file) return
    setError('')
    setProblems([])
    setStep('checking')
    try {
      const parsed = toRows(await file.text())
      const result = await api.post('students/import', { rows: parsed, check_only: true })
      setRows(parsed)
      setProblems(result.errors)
      setStep(result.errors.length ? 'choose' : 'ready')
    } catch (err) {
      setError(err.isAxiosError ? errorText(err) : err.message)
      setStep('choose')
    }
  }

  const run = async () => {
    setStep('importing')
    const added = []
    try {
      for (let start = 0; start < rows.length; start += BATCH) {
        const result = await api.post('students/import', { rows: rows.slice(start, start + BATCH) })
        if (result.errors.length) throw new Error(`Row ${result.errors[0].line}: ${result.errors[0].message}`)
        added.push(...result.accounts)
        setAccounts([...added])
      }
    } catch (err) {
      setError(`Stopped after ${added.length} of ${rows.length} students. ${err.isAxiosError ? errorText(err) : err.message}`)
    }
    setStep('done')
    onImported()
  }

  const count = `${rows.length} ${rows.length === 1 ? 'student' : 'students'}`
  const saveLogins = () => downloadCsv('student-logins', [['Name', 'Register number', 'Username', 'Temporary password'], ...accounts.map(Object.values)])

  if (step === 'importing' || step === 'done') {
    return (
      <Modal title={step === 'done' ? `${accounts.length} students added` : 'Adding students'} description={step === 'done' ? 'Download the logins now. The passwords will not be shown again.' : 'Keep this window open until it finishes.'} onClose={step === 'done' ? onClose : () => {}}>
        {step === 'importing' && <><progress className="import-progress" value={accounts.length} max={rows.length} aria-label="Students added" /><p className="hint" role="status">{accounts.length} of {rows.length} added</p></>}
        <Message>{error}</Message>
        {step === 'done' && <footer><button className="button" onClick={onClose}>Close</button><button className="button button-primary" onClick={saveLogins} disabled={!accounts.length}>Download logins</button></footer>}
      </Modal>
    )
  }

  return (
    <Modal title="Import students" description="Add a whole class from a CSV file saved in Excel or Google Sheets." onClose={onClose}>
      <ol className="import-steps">
        <li>
          <span>Download the template and fill in one student per row. Use department codes such as CS. Separate several course codes with a semicolon.</span>
          <button className="button button-small" onClick={() => downloadCsv('student-template', [COLUMNS, ['Example Student', 'STU-2026-001', 'student@example.com', 'CS', '1', 'A', 'CS101;CS201']])}>Download template</button>
        </li>
        <li><label className="field"><span>Choose your CSV file</span><input type="file" accept=".csv,text/csv" onChange={choose} disabled={step === 'checking'} /></label></li>
      </ol>
      {step === 'checking' && <Message type="info">Checking the file…</Message>}
      {step === 'ready' && <Message type="success">{count} checked. Everything looks right.</Message>}
      <Message>{error}</Message>
      {problems.length > 0 && (
        <div className="message message-error" role="alert">
          <strong>Fix {problems.length === 1 ? 'this row' : `these ${problems.length} rows`} and choose the file again. Nothing was added.</strong>
          <ul className="import-problems">{problems.slice(0, 50).map((problem) => <li key={problem.line}>Row {problem.line}: {problem.message}</li>)}</ul>
        </div>
      )}
      <footer><button className="button" onClick={onClose}>Cancel</button><button className="button button-primary" onClick={run} disabled={step !== 'ready'}>{step === 'ready' ? `Add ${count}` : 'Add students'}</button></footer>
    </Modal>
  )
}
