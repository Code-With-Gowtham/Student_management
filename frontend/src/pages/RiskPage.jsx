import { useState } from 'react'
import { Link } from 'react-router-dom'
import { byId, formatDate, useLoad } from '../api'
import { DataTable, LoadError, Loading, Message, PageHeader, Person, Status } from '../ui'

const LEVELS = ['High', 'Medium', 'Low']
const whole = (share) => `${Math.round(share * 100)}%`

export default function RiskPage() {
  const { data, error, reload } = useLoad('risk', 'students', 'courses')
  const [level, setLevel] = useState('')
  const [{ model, predictions, waiting }, students, courses] = data || [{}, [], []]
  const studentById = byId(students)
  const courseById = byId(courses)
  const simulated = model?.source === 'simulated'

  const columns = [
    { label: 'Student', render: (row) => <Link className="person-link" to={`/students/${row.student_id}/report`}><Person name={studentById[row.student_id]?.name || 'Unknown'} detail={studentById[row.student_id]?.register_number} /></Link>, text: (row) => studentById[row.student_id]?.name || 'Unknown' },
    { label: 'Course', render: (row) => `${courseById[row.course_id]?.code} · ${courseById[row.course_id]?.title}` },
    { label: 'Risk', render: (row) => <Status value={row.level} />, text: (row) => row.level, sort: (row) => row.chance },
    { label: 'Chance of failing', render: (row) => whole(row.chance), sort: (row) => row.chance },
    { label: 'What raises it', render: (row) => row.reasons.join('. ') || 'Nothing stands out' },
  ]

  return (
    <>
      <PageHeader title="Student risk" description="Who may need help before the final exam." />
      {error ? <LoadError error={error} onRetry={reload} /> : !data ? <Loading /> : (
        <div className="risk-page">
          {simulated && <Message type="info">Demo model: it learned from {model.rows.toLocaleString()} simulated students. Do not use it for decisions about real students until it is trained on your college’s own results.</Message>}
          <DataTable
            label="Student risk"
            rows={predictions.filter((row) => !level || row.level === level)}
            columns={columns}
            exportName="student-risk"
            searchLabel="Search student or course"
            searchText={(row) => `${studentById[row.student_id]?.name} ${studentById[row.student_id]?.register_number} ${courseById[row.course_id]?.code} ${courseById[row.course_id]?.title}`}
            emptyTitle={level ? `No one is at ${level.toLowerCase()} risk` : 'No predictions yet'}
            emptyText="A prediction needs at least 5 classes and one mark in a course, before its final exam is entered."
          >
            <select aria-label="Filter by risk" value={level} onChange={(event) => setLevel(event.target.value)}>
              <option value="">All risk levels</option>
              {LEVELS.map((value) => <option key={value}>{value}</option>)}
            </select>
          </DataTable>
          {waiting > 0 && <p className="hint">{waiting} {waiting === 1 ? 'enrolment does' : 'enrolments do'} not have enough attendance or marks for a prediction yet.</p>}
          <section className="card panel risk-about">
            <h2>How this works</h2>
            <p>A machine learning model (logistic regression) looks at attendance, late arrivals and marks so far, and estimates the chance of scoring below {model.pass_percent}% in the final exam. High risk is 60% or more, and medium is 30% or more.</p>
            <p>It was tested on {model.test.rows} {simulated ? 'simulated students' : 'past results'} it had not seen, of which {model.test.fails} were fails:</p>
            <table aria-label="Test results">
              <thead><tr><th scope="col">Method</th><th scope="col">Fails it found</th><th scope="col">Warnings that were right</th></tr></thead>
              <tbody>
                <tr><th scope="row">This model</th><td>{whole(model.test.model.caught)}</td><td>{whole(model.test.model.correct)}</td></tr>
                <tr><th scope="row">Attendance below 75% only</th><td>{whole(model.test.attendance_rule.caught)}</td><td>{whole(model.test.attendance_rule.correct)}</td></tr>
              </tbody>
            </table>
            <p className="hint">Trained on {formatDate(model.trained_on)}. It makes mistakes, so talk to the student before acting. Students cannot see this page.</p>
          </section>
        </div>
      )}
    </>
  )
}
