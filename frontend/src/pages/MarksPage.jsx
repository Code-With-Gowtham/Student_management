import { useState } from 'react'
import { byId, percent, useApp, useArrival, useLoad } from '../api'
import { DataTable, Field, FormModal, LoadError, Loading, PageHeader, Person } from '../ui'

export default function MarksPage() {
  const { api, isStaff, notify } = useApp()
  const { data, error, reload } = useLoad('marks', 'students', 'courses', 'enrollments')
  const [dialog, setDialog] = useState(null)
  const [message, setMessage] = useState('')
  const [courseId, setCourseId] = useState('')
  const [marks, students, courses, enrollments] = data || [[], [], [], []]
  const ownCourses = courses.filter((course) => course.can_manage)
  const enrolled = new Set(enrollments.filter((row) => row.course_id === Number(courseId)).map((row) => row.student_id))
  const classList = students.filter((student) => enrolled.has(student.id))
  const studentById = byId(students)
  const startAdding = () => {
    setMessage('')
    setCourseId('')
    setDialog({ type: 'add' })
  }
  useArrival((arrival) => { if (arrival.add && isStaff) startAdding() })
  const courseById = byId(courses)

  // The dialog stays open with the same course and exam, ready for the next student.
  const add = async (values, form) => {
    await api.post('marks', {
      student_id: Number(values.student_id),
      course_id: Number(values.course_id),
      exam_type: values.exam_type,
      score: Number(values.score),
      total: Number(values.total),
    })
    setMessage(`Saved ${values.score}/${values.total} for ${studentById[values.student_id].name}. Choose the next student or close.`)
    form.elements.student_id.value = ''
    form.elements.score.value = ''
    form.elements.student_id.focus()
    reload()
  }

  const finish = (text) => {
    notify(text)
    setDialog(null)
    reload()
  }
  const edit = async (values) => {
    await api.put(`marks/${dialog.mark.id}`, { exam_type: values.exam_type, score: Number(values.score), total: Number(values.total) })
    finish('Mark updated.')
  }
  const remove = async () => {
    await api.delete(`marks/${dialog.mark.id}`)
    finish('Mark deleted.')
  }
  const describe = (mark) => `${studentById[mark.student_id]?.name}, ${courseById[mark.course_id]?.code} ${mark.exam_type}`

  const studentColumn = { label: 'Student', render: (mark) => <Person name={studentById[mark.student_id]?.name || 'Unknown'} detail={studentById[mark.student_id]?.register_number} />, text: (mark) => studentById[mark.student_id]?.name || 'Unknown' }
  const columns = [
    { label: 'Course', render: (mark) => `${courseById[mark.course_id]?.code} · ${courseById[mark.course_id]?.title}` },
    { label: 'Exam', render: (mark) => mark.exam_type },
    { label: 'Score', render: (mark) => <span className="score"><strong>{mark.score}</strong> / {mark.total}</span>, text: (mark) => `${mark.score} / ${mark.total}`, sort: (mark) => mark.score },
    { label: 'Percent', render: (mark) => (percent(mark) === null ? '—' : `${percent(mark)}%`), sort: (mark) => percent(mark) ?? -1 },
  ]
  const actions = {
    label: 'Actions',
    action: true,
    render: (mark) => courseById[mark.course_id]?.can_manage && (
      <span className="row-actions">
        <button className="button button-small" onClick={() => setDialog({ type: 'edit', mark })} aria-label={`Edit mark for ${describe(mark)}`}>Edit</button>
        <button className="button button-small button-quiet button-remove" onClick={() => setDialog({ type: 'delete', mark })} aria-label={`Delete mark for ${describe(mark)}`}>Delete</button>
      </span>
    ),
  }

  return (
    <>
      <PageHeader title={isStaff ? 'Marks' : 'My marks'} description={isStaff ? 'Exam results for every student.' : 'Your exam results so far.'}>
        {isStaff && <button className="button button-primary" disabled={!data} onClick={startAdding}>Enter marks</button>}
      </PageHeader>
      {error ? <LoadError error={error} onRetry={reload} /> : !data ? <Loading /> : (
        <DataTable
          label="Marks"
          rows={[...marks].sort((a, b) => b.id - a.id)}
          columns={isStaff ? [studentColumn, ...columns, actions] : columns}
          exportName={isStaff && 'marks'}
          searchLabel={isStaff ? 'Search student, course or exam' : 'Search course or exam'}
          searchText={(mark) => `${studentById[mark.student_id]?.name} ${studentById[mark.student_id]?.register_number} ${courseById[mark.course_id]?.code} ${courseById[mark.course_id]?.title} ${mark.exam_type}`}
          emptyTitle="No marks yet"
          emptyText={isStaff ? 'Use “Enter marks” to add the first result.' : 'Results appear here once your faculty enter them.'}
        />
      )}
      {dialog?.type === 'add' && (
        <FormModal title="Enter marks" submitLabel="Save mark" cancelLabel="Close" message={message} onSubmit={add} onClose={() => setDialog(null)}>
          <Field label="Course">
            <select name="course_id" required value={courseId} onChange={(event) => setCourseId(event.target.value)}><option value="" disabled>{ownCourses.length || !data ? 'Choose a course' : 'No courses assigned to you'}</option>{ownCourses.map((course) => <option key={course.id} value={course.id}>{course.code} · {course.title}</option>)}</select>
          </Field>
          <Field label="Exam" hint="For example, Midterm or Final">
            <input name="exam_type" required maxLength="40" list="exam-types" autoComplete="off" />
          </Field>
          <datalist id="exam-types">{[...new Set(['Midterm', 'Final', 'Quiz', 'Assignment', ...marks.map((mark) => mark.exam_type)])].map((name) => <option key={name} value={name} />)}</datalist>
          <Field label="Student">
            <select key={courseId} name="student_id" required defaultValue="" disabled={!courseId}><option value="" disabled>{courseId && !classList.length ? 'Nobody is enrolled' : 'Choose a student'}</option>{classList.map((student) => <option key={student.id} value={student.id}>{student.name} · {student.register_number}</option>)}</select>
          </Field>
          <Field label="Score"><input name="score" type="number" min="0" step="any" required /></Field>
          <Field label="Out of"><input name="total" type="number" min="1" step="any" defaultValue="100" required /></Field>
        </FormModal>
      )}
      {dialog?.type === 'edit' && (
        <FormModal title="Edit mark" description={describe(dialog.mark)} submitLabel="Save changes" onSubmit={edit} onClose={() => setDialog(null)}>
          <Field label="Exam"><input name="exam_type" defaultValue={dialog.mark.exam_type} required maxLength="40" autoComplete="off" /></Field>
          <Field label="Score"><input name="score" type="number" min="0" step="any" defaultValue={dialog.mark.score} required /></Field>
          <Field label="Out of"><input name="total" type="number" min="1" step="any" defaultValue={dialog.mark.total} required /></Field>
        </FormModal>
      )}
      {dialog?.type === 'delete' && <FormModal danger title="Delete this mark?" description={`${describe(dialog.mark)}: ${dialog.mark.score} / ${dialog.mark.total}. It cannot be undone.`} submitLabel="Delete mark" onSubmit={remove} onClose={() => setDialog(null)} />}
    </>
  )
}
