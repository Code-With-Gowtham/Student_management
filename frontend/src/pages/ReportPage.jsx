import { useParams } from 'react-router-dom'
import { formatDate, today, useApp, useLoad } from '../api'
import { LoadError, Loading, PageHeader } from '../ui'

const share = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : '—')

export default function ReportPage() {
  const { user } = useApp()
  const { id = user.student_id } = useParams()
  const { data, error, reload } = useLoad(`students/${id}/report`)
  if (error) return <LoadError error={error} onRetry={reload} />
  if (!data) return <Loading />

  const [{ student, courses, grade_point_average: average }] = data
  const attended = courses.reduce((sum, course) => sum + course.attended, 0)
  const classes = courses.reduce((sum, course) => sum + course.classes, 0)
  const details = [
    ['Register number', student.register_number], ['Department', student.department?.name],
    ['Year and section', `Year ${student.year}, section ${student.section}`], ['Date', formatDate(today())],
  ]

  return (
    <>
      <PageHeader title="Report card" description={student.name}>
        <button className="button button-primary" onClick={() => window.print()}>Print or save as PDF</button>
      </PageHeader>
      <article className="card report">
        <header>
          <div className="brand"><span className="brand-mark" aria-hidden="true">VE</span>Vertex Engineering College</div>
          <h2>{student.name}</h2>
          <dl>{details.map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value || '—'}</dd></div>)}</dl>
        </header>
        {courses.length === 0 ? <div className="empty"><strong>No courses yet</strong><p>Results appear here after enrolment in a course.</p></div> : (
          <div className="report-scroll" role="region" aria-label="Results" tabIndex="0">
            <table aria-label="Results by course">
              <thead><tr>{['Course', 'Grade', 'Points', 'Percent', 'Attendance', 'Exams'].map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
              <tbody>
                {courses.map((course) => (
                  <tr key={course.id}>
                    <th scope="row">{course.title}<small>{course.code}</small></th>
                    <td><strong>{course.grade ?? '—'}</strong></td>
                    <td>{course.points ?? '—'}</td>
                    <td>{course.percent === null ? '—' : `${course.percent}%`}</td>
                    <td>{share(course.attended, course.classes)}</td>
                    <td>{course.exams.length ? course.exams.map((exam) => <span className="exam" key={exam.id}>{exam.exam_type} {exam.score}/{exam.total}</span>) : 'No marks yet'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <dl className="report-totals">
          <div><dt>Grade point average</dt><dd>{average === null ? '—' : `${average.toFixed(2)} / 10`}</dd></div>
          <div><dt>Overall attendance</dt><dd>{share(attended, classes)}</dd></div>
        </dl>
        <p className="hint">Each course counts equally towards the average. Grades: O 90 and above, A+ 80, A 70, B+ 60, B 50, C 40, F below 40.</p>
        <div className="signatures"><span>Class advisor</span><span>Principal</span></div>
      </article>
    </>
  )
}
