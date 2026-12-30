import { Link } from 'react-router-dom'
import { byId, formatDate, percent, useApp, useLoad } from '../api'
import { Icon, LoadError, Loading, PageHeader, Person, Status } from '../ui'

const greeting = () => {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  return hour < 17 ? 'Good afternoon' : 'Good evening'
}

const rate = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : '—')

const Tile = ({ label, icon, value, detail, to }) => (
  <Link className="tile" to={to}><span>{label}<Icon name={icon} /></span><strong>{value}</strong>{detail && <small>{detail}</small>}</Link>
)

const Panel = ({ title, to, linkText, empty, children }) => (
  <section className="card panel">
    <header><h2>{title}</h2><Link to={to}>{linkText}</Link></header>
    {children.flat().filter(Boolean).length ? <ul>{children}</ul> : <p className="hint">{empty}</p>}
  </section>
)

export default function DashboardPage() {
  const { user, isStaff } = useApp()
  const date = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  return (
    <>
      <PageHeader title={`${greeting()}, ${user.name || user.username}`} description={date}>
        {isStaff && <Link className="button" to="/marks">Go to marks</Link>}
        {user.student_id && <Link className="button button-primary" to="/report">View report card</Link>}
        {isStaff && <Link className="button button-primary" to="/attendance">Take attendance</Link>}
      </PageHeader>
      {isStaff ? <StaffOverview /> : <StudentOverview />}
    </>
  )
}

// Shown to admins until the college has its first records.
function GettingStarted({ summary }) {
  const steps = [
    ['Add your faculty', 'Each person gets their own login.', '/faculty', summary.count_faculty > 0, true],
    ['Add your students', 'You will see a username and one-time password for each.', '/students', summary.count_students > 0, true],
    ['Fill your courses', 'Choose who teaches and who takes each course.', '/courses', summary.count_enrollments > 0],
    ['Take attendance', 'Choose a course and mark the whole class.', '/attendance', summary.count_attendance > 0],
    ['Enter marks', 'Students see their results straight away.', '/marks', summary.recent_marks.length > 0, true],
  ]
  const done = steps.filter((step) => step[3]).length
  const next = steps.findIndex((step) => !step[3])
  if (done === steps.length) return null
  return (
    <section className="card setup">
      <header><div><h2>Set up your college</h2><p className="hint">{done} of {steps.length} steps done</p></div>
        <progress value={done} max={steps.length} aria-label="Setup progress" /></header>
      <ol>
        {steps.map(([title, text, to, complete, add], index) => (
          <li key={title} className={complete ? 'done' : undefined}>
            <span className="step">{complete ? <Icon name="check" /> : index + 1}</span>
            <span><strong>{title}{complete && <span className="sr-only"> (done)</span>}</strong><small>{text}</small></span>
            {!complete && <Link className={`button button-small ${index === next ? 'button-primary' : ''}`} to={to} state={add && { arrival: { add: true } }} aria-label={title}>Start</Link>}
          </li>
        ))}
      </ol>
    </section>
  )
}

function StaffOverview() {
  const { isAdmin } = useApp()
  const { data, error, reload } = useLoad('dashboard', 'courses', 'departments')
  if (error) return <LoadError error={error} onRetry={reload} />
  if (!data) return <Loading />

  const [summary, courses, departments] = data
  const courseById = byId(courses)
  const studentById = byId(summary.students)
  const sizes = departments
    .map((department) => ({ ...department, count: summary.students.filter((student) => student.department_id === department.id).length }))
    .sort((a, b) => b.count - a.count)
  const largest = Math.max(1, ...sizes.map((department) => department.count))

  return (
    <>
      {isAdmin && <GettingStarted summary={summary} />}
      <div className="tiles">
        <Tile label="Students" icon="students" value={summary.count_students} to="/students" />
        <Tile label="Faculty" icon="faculty" value={summary.count_faculty} to="/faculty" />
        <Tile label="Courses" icon="courses" value={summary.count_courses} detail={`${summary.count_departments} departments`} to="/courses" />
        <Tile label="Attendance rate" icon="attendance" value={rate(summary.count_attended, summary.count_attendance)} detail={summary.count_attendance ? `${summary.count_attended} of ${summary.count_attendance} records, including late` : 'Nothing recorded yet'} to="/attendance" />
      </div>
      <div className="panels">
        <section className="card panel">
          <header><h2>Attendance by day</h2><Link to="/attendance">Open register</Link></header>
          {summary.attendance_by_day.length ? (
            <ol className="columns" aria-label="Attendance rate for the latest recorded days">
              {summary.attendance_by_day.map((day) => (
                <li key={day.date} title={`${formatDate(day.date)}: ${day.attended} of ${day.total} attended`}>
                  <span className="column"><strong>{rate(day.attended, day.total)}</strong><i style={{ height: `${(day.attended / day.total) * 170}px` }} /></span>
                  <small>{formatDate(day.date).replace(/ \d{4}$/, '')}</small>
                </li>
              ))}
            </ol>
          ) : <p className="hint">Save a register to see attendance here.</p>}
        </section>
        <Panel title="Low attendance" to="/students" linkText="All students" empty={summary.count_attendance ? 'Every student is at 75% or above.' : 'Students below 75% appear here once attendance is recorded.'}>
          {summary.low_attendance.map((row) => (
            <li key={row.student_id}><Link className="person-link" to={`/students/${row.student_id}/report`}><Person name={studentById[row.student_id]?.name || 'Unknown'} detail={`Attended ${row.attended} of ${row.total}`} /></Link><span className="status status-absent">{rate(row.attended, row.total)}</span></li>
          ))}
          {summary.count_low_attendance > 5 && <li key="more"><small>And {summary.count_low_attendance - 5} more below 75%</small></li>}
        </Panel>
        <section className="card panel">
          <header><h2>Students by department</h2><Link to="/students">All students</Link></header>
          <table className="bars" aria-label="Students by department">
            <tbody>
              {sizes.map((department) => (
                <tr key={department.id} title={`${department.name}: ${department.count} of ${summary.count_students} students`}>
                  <th scope="row">{department.name}</th>
                  <td><span className="bar" style={{ width: `${(department.count / largest) * 85}%` }} />{department.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <Panel title="Latest marks" to="/marks" linkText="All marks" empty="No marks entered yet.">
          {summary.recent_marks.slice(0, 5).map((mark) => (
            <li key={mark.id}><span><strong>{studentById[mark.student_id]?.name}</strong><small>{courseById[mark.course_id]?.code} · {mark.exam_type}</small></span><span className="score"><strong>{mark.score}</strong> / {mark.total}</span></li>
          ))}
        </Panel>
      </div>
    </>
  )
}

function StudentOverview() {
  const { data, error, reload } = useLoad('attendance', 'marks', 'courses')
  if (error) return <LoadError error={error} onRetry={reload} />
  if (!data) return <Loading />

  const [attendance, marks, courses] = data
  const courseById = byId(courses)
  const attended = attendance.filter((record) => record.status !== 'Absent').length
  const byCourse = courses.map((course) => {
    const records = attendance.filter((record) => record.course_id === course.id)
    return { ...course, total: records.length, attended: records.filter((record) => record.status !== 'Absent').length }
  }).filter((course) => course.total)
  const scores = marks.map(percent).filter((score) => score !== null)
  const average = scores.length ? `${Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length)}%` : '—'

  return (
    <>
      <div className="tiles">
        <Tile label="Attendance" icon="attendance" value={rate(attended, attendance.length)} detail={attendance.length ? `${attended} of ${attendance.length} classes, including late` : 'No classes recorded yet'} to="/attendance" />
        <Tile label="Average mark" icon="marks" value={average} detail={scores.length ? `Across ${scores.length} ${scores.length === 1 ? 'exam' : 'exams'}` : 'No marks yet'} to="/marks" />
      </div>
      <div className="panels">
        <Panel title="Attendance by course" to="/attendance" linkText="All attendance" empty="Your attendance appears here once a register is saved.">
          {byCourse.map((course) => (
            <li key={course.id}><span><strong>{course.title}</strong><small>Attended {course.attended} of {course.total}</small></span>
              <span className={`status status-${course.attended / course.total < 0.75 ? 'absent' : 'present'}`}>{rate(course.attended, course.total)}{course.attended / course.total < 0.75 && ' · Below 75%'}</span></li>
          ))}
        </Panel>
        <Panel title="Latest attendance" to="/attendance" linkText="All attendance" empty="Your attendance appears here once a register is saved.">
          {[...attendance].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5).map((record) => (
            <li key={record.id}><span><strong>{courseById[record.course_id]?.title}</strong><small>{formatDate(record.date)}</small></span><Status value={record.status} /></li>
          ))}
        </Panel>
        <Panel title="Latest marks" to="/marks" linkText="All marks" empty="Your results appear here once they are entered.">
          {[...marks].sort((a, b) => b.id - a.id).slice(0, 5).map((mark) => (
            <li key={mark.id}><span><strong>{courseById[mark.course_id]?.title}</strong><small>{mark.exam_type}</small></span><span className="score"><strong>{mark.score}</strong> / {mark.total}</span></li>
          ))}
        </Panel>
      </div>
    </>
  )
}
