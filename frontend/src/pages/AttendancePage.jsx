import { useState } from 'react'
import { Link } from 'react-router-dom'
import { byId, errorText, formatDate, today, useApp, useLoad } from '../api'
import { DataTable, DepartmentOptions, Field, FormModal, LoadError, Loading, Message, PageHeader, Person, Status } from '../ui'

const STATUSES = ['Present', 'Absent', 'Late']

export default function AttendancePage() {
  const { isStaff } = useApp()
  const { data, error, reload } = useLoad('attendance', 'students', 'courses', 'departments', 'enrollments')
  const [view, setView] = useState('register')

  return (
    <>
      <PageHeader title={isStaff ? 'Attendance' : 'My attendance'} description={isStaff ? 'Take the register for a class, or look up past records.' : 'Every class recorded for you.'}>
        {isStaff && (
          <div className="segmented" role="group" aria-label="View">
            <button aria-pressed={view === 'register'} onClick={() => setView('register')}>Take attendance</button>
            <button aria-pressed={view === 'records'} onClick={() => setView('records')}>Records</button>
          </div>
        )}
      </PageHeader>
      {error && <LoadError error={error} onRetry={reload} />}
      {!data && !error && <Loading />}
      {/* The register stays mounted so unsaved choices survive a look at the records. */}
      {data && isStaff && <div hidden={view !== 'register'}><Register data={data} reload={reload} /></div>}
      {data && (!isStaff || view === 'records') && <Records data={data} isStaff={isStaff} reload={reload} />}
    </>
  )
}

function Register({ data, reload }) {
  const { api, isAdmin, notify } = useApp()
  const [attendance, everyone, allCourses, departments, enrollments] = data
  const courses = allCourses.filter((course) => course.can_manage)
  const [courseId, setCourseId] = useState('')
  const [date, setDate] = useState(today())
  const [department, setDepartment] = useState('')
  const [year, setYear] = useState('')
  const [draft, setDraft] = useState({}) // 'course|date|student' -> status not saved yet
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const enrolled = new Set(enrollments.filter((row) => row.course_id === Number(courseId)).map((row) => row.student_id))
  const students = everyone.filter((student) => enrolled.has(student.id))
  const prefix = `${courseId}|${date}|`
  const saved = {}
  attendance.forEach((record) => {
    if (record.course_id === Number(courseId) && record.date === date) saved[record.student_id] = record.status
  })
  const shown = students.filter((student) => (
    (!department || student.department_id === Number(department)) && (!year || student.year === Number(year))
  ))
  const statusOf = (student) => draft[prefix + student.id] ?? saved[student.id]
  const changed = students.filter((student) => draft[prefix + student.id] && draft[prefix + student.id] !== saved[student.id])
  const unmarked = shown.filter((student) => !statusOf(student))
  const years = [...new Set(students.map((student) => student.year))].sort((a, b) => a - b)

  const chooseCourse = (event) => {
    setCourseId(event.target.value)
    setDepartment('')
    setYear('')
  }
  const markRest = () => setDraft({ ...draft, ...Object.fromEntries(unmarked.map((student) => [prefix + student.id, 'Present'])) })

  const save = async () => {
    setSaving(true)
    setError('')
    const done = []
    let failure
    // A few at a time, so a large class does not flood the server.
    for (let start = 0; start < changed.length && !failure; start += 5) {
      const batch = changed.slice(start, start + 5)
      const results = await Promise.allSettled(batch.map((student) => (
        api.post('attendance', { student_id: student.id, course_id: Number(courseId), date, status: draft[prefix + student.id] })
      )))
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') done.push(prefix + batch[index].id)
        else failure = result.reason
      })
    }
    if (done.length) await reload()
    setDraft((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !done.includes(key))))
    if (failure) setError(`Saved ${done.length} of ${changed.length}. ${errorText(failure)} The rest are still marked below, so you can save again.`)
    else notify(`Attendance saved for ${done.length} ${done.length === 1 ? 'student' : 'students'}.`)
    setSaving(false)
  }

  return (
    <section className="card">
      <div className="form-grid">
        <Field label="Course">
          <select value={courseId} onChange={chooseCourse} disabled={saving}>
            <option value="" disabled>Choose a course</option>
            {courses.map((course) => <option key={course.id} value={course.id}>{course.code} · {course.title}</option>)}
          </select>
        </Field>
        <Field label="Date"><input type="date" value={date} max={today()} required disabled={saving} onChange={(event) => setDate(event.target.value)} /></Field>
        <Field label="Department">
          <select value={department} onChange={(event) => setDepartment(event.target.value)}><option value="">All departments</option><DepartmentOptions departments={departments} /></select>
        </Field>
        <Field label="Year">
          <select value={year} onChange={(event) => setYear(event.target.value)}><option value="">All years</option>{years.map((value) => <option key={value} value={value}>Year {value}</option>)}</select>
        </Field>
      </div>

      {courses.length === 0 ? (
        <div className="empty"><strong>You have no courses yet</strong><p>{isAdmin ? 'Add one on the Courses page.' : 'Ask your administrator to assign you to a course.'}</p></div>
      ) : !courseId || !date ? (
        <div className="empty"><strong>Choose a course and date to start</strong><p>The class list appears here.</p></div>
      ) : students.length === 0 ? (
        <div className="empty"><strong>Nobody is enrolled in this course</strong><p>{isAdmin ? 'Choose its students with the People button on the Courses page.' : 'Ask your administrator to enrol the class.'}</p>{isAdmin && <Link className="button" to="/courses">Go to courses</Link>}</div>
      ) : shown.length === 0 ? (
        <div className="empty"><strong>No students match</strong><p>Try another department or year.</p></div>
      ) : (
        <>
          <div className="register-summary">
            <span>{shown.length - unmarked.length} of {shown.length} marked</span>
            <button className="button button-small" onClick={markRest} disabled={saving || unmarked.length === 0}>Mark the rest present</button>
          </div>
          <ul className="register">
            {shown.map((student) => (
              <li key={student.id}>
                <Person name={student.name} detail={student.register_number} />
                <fieldset className="choice" disabled={saving}>
                  <legend className="sr-only">Attendance for {student.name}</legend>
                  {STATUSES.map((status) => (
                    <label key={status} className={`choice-${status.toLowerCase()}`}>
                      <input type="radio" name={`status-${student.id}`} checked={statusOf(student) === status} onChange={() => setDraft({ ...draft, [prefix + student.id]: status })} />
                      <span>{status}</span>
                    </label>
                  ))}
                </fieldset>
              </li>
            ))}
          </ul>
        </>
      )}
      <Message>{error}</Message>
      {courseId && date && (
        <div className="save-bar">
          <span role="status">{changed.length ? `${changed.length} unsaved ${changed.length === 1 ? 'change' : 'changes'}` : 'No unsaved changes'}</span>
          <button className="button button-primary" onClick={save} disabled={saving || changed.length === 0}>{saving ? 'Saving…' : 'Save attendance'}</button>
        </div>
      )}
    </section>
  )
}

function Records({ data, isStaff, reload }) {
  const { api, notify } = useApp()
  const [removing, setRemoving] = useState(null)
  const [attendance, students, courses] = data
  const [status, setStatus] = useState('')
  const studentById = byId(students)
  const courseById = byId(courses)
  const rows = attendance.filter((record) => !status || record.status === status).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
  const studentColumn = { label: 'Student', render: (record) => <Person name={studentById[record.student_id]?.name || 'Unknown'} detail={studentById[record.student_id]?.register_number} />, text: (record) => studentById[record.student_id]?.name || 'Unknown' }
  const columns = [
    { label: 'Course', render: (record) => `${courseById[record.course_id]?.code} · ${courseById[record.course_id]?.title}` },
    { label: 'Date', render: (record) => formatDate(record.date), sort: (record) => record.date },
    { label: 'Status', render: (record) => <Status value={record.status} />, text: (record) => record.status },
  ]
  const actions = {
    label: 'Actions',
    action: true,
    render: (record) => courseById[record.course_id]?.can_manage && <button className="button button-small button-quiet button-remove" onClick={() => setRemoving(record)} aria-label={`Delete ${studentById[record.student_id]?.name}, ${formatDate(record.date)}`}>Delete</button>,
  }
  const remove = async () => {
    await api.delete(`attendance/${removing.id}`)
    notify('Attendance record deleted.')
    setRemoving(null)
    reload()
  }

  return (
    <>
      <DataTable
        label="Attendance records"
        rows={rows}
        columns={isStaff ? [studentColumn, ...columns, actions] : columns}
        exportName={isStaff && 'attendance'}
        searchLabel={isStaff ? 'Search student or course' : 'Search course'}
        searchText={(record) => `${studentById[record.student_id]?.name} ${studentById[record.student_id]?.register_number} ${courseById[record.course_id]?.code} ${courseById[record.course_id]?.title}`}
        emptyTitle="No attendance to show"
        emptyText="Records appear here once a register is saved."
      >
        <select aria-label="Filter by status" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="">All statuses</option>
          {STATUSES.map((value) => <option key={value}>{value}</option>)}
        </select>
      </DataTable>
      {removing && <FormModal danger title="Delete this record?" description={`${studentById[removing.student_id]?.name}, ${courseById[removing.course_id]?.code}, ${formatDate(removing.date)}. To correct a status instead, use Take attendance.`} submitLabel="Delete record" onSubmit={remove} onClose={() => setRemoving(null)} />}
    </>
  )
}
