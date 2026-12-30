import { useState } from 'react'
import { byId, useApp, useArrival, useLoad } from '../api'
import { DataTable, DepartmentOptions, Field, FormModal, LoadError, Loading, PageHeader } from '../ui'
import CoursePeople from './CoursePeople'

export default function CoursesPage() {
  const { api, isAdmin, isStaff, notify } = useApp()
  const { data, error, reload } = useLoad('courses', 'departments', 'faculty', 'enrollments', 'students')
  const [dialog, setDialog] = useState(null)
  const [courses, departments, faculty, enrollments, students] = data || [[], [], [], [], []]
  const facultyById = byId(faculty)
  const taking = new Set(enrollments.map((row) => row.course_id))
  const teachers = (course) => course.faculty_ids.map((id) => facultyById[id]?.name).filter(Boolean).join(', ') || 'Not assigned'
  const departmentById = byId(departments)
  const [search, setSearch] = useState({})
  const close = () => setDialog(null)
  useArrival((arrival) => {
    if (arrival.add && isAdmin) setDialog({ type: 'course' })
    if (arrival.query) setSearch({ query: arrival.query, key: Date.now() })
  })

  const finish = (text) => {
    notify(text)
    close()
    reload()
  }
  const saveCourse = async (values) => {
    const payload = { ...values, department_id: Number(values.department_id) }
    if (dialog.course) await api.put(`courses/${dialog.course.id}`, payload)
    else await api.post('courses', payload)
    finish(`Course ${values.code} was ${dialog.course ? 'updated' : 'added'}.`)
  }
  const deleteCourse = async () => {
    await api.delete(`courses/${dialog.course.id}`)
    finish(`Course ${dialog.course.code} was deleted.`)
  }
  const savePeople = async (people) => {
    await api.put(`courses/${dialog.course.id}/people`, people)
    finish(`People in ${dialog.course.code} were updated.`)
  }
  const addDepartment = async (values) => {
    await api.post('departments', values)
    finish(`Department ${values.code} was added.`)
  }

  const columns = [
    { label: 'Code', render: (course) => <strong>{course.code}</strong>, text: (course) => course.code },
    { label: 'Title', render: (course) => course.title },
    { label: 'Department', render: (course) => departmentById[course.department_id]?.code || '—' },
    { label: 'Taught by', render: teachers },
    isStaff
      ? { label: 'Students', render: (course) => course.student_count, sort: (course) => course.student_count }
      : { label: 'Enrolled', render: (course) => (taking.has(course.id) ? 'Yes' : 'No') },
  ]
  if (isAdmin) {
    columns.push({
      label: 'Actions',
      action: true,
      render: (course) => (
        <span className="row-actions">
          <button className="button button-small" onClick={() => setDialog({ type: 'people', course })} aria-label={`People in ${course.code}`}>People</button>
          <button className="button button-small button-quiet" onClick={() => setDialog({ type: 'course', course })} aria-label={`Edit ${course.code}`}>Edit</button>
          <button className="button button-small button-quiet button-remove" onClick={() => setDialog({ type: 'delete', course })} aria-label={`Delete ${course.code}`}>Delete</button>
        </span>
      ),
    })
  }

  return (
    <>
      <PageHeader title="Courses" description="What each department teaches.">
        {isAdmin && <button className="button" onClick={() => setDialog({ type: 'department' })}>Add department</button>}
        {isAdmin && <button className="button button-primary" onClick={() => setDialog({ type: 'course' })} disabled={!data}>Add course</button>}
      </PageHeader>
      {error ? <LoadError error={error} onRetry={reload} /> : !data ? <Loading /> : (
        <DataTable
          key={search.key}
          initialQuery={search.query}
          label="Courses"
          rows={courses}
          searchLabel="Search code, title or faculty"
          searchText={(course) => `${course.code} ${course.title} ${departmentById[course.department_id]?.name} ${teachers(course)}`}
          emptyTitle="No courses yet"
          emptyText="Courses added by an administrator appear here."
          columns={columns}
          exportName={isStaff && 'courses'}
        />
      )}
      {dialog?.type === 'course' && (
        <FormModal title={dialog.course ? `Edit ${dialog.course.code}` : 'Add course'} submitLabel={dialog.course ? 'Save changes' : 'Add course'} onSubmit={saveCourse} onClose={close}>
          <Field label="Course code" hint="For example, CS301"><input name="code" defaultValue={dialog.course?.code} required maxLength="30" autoComplete="off" /></Field>
          <Field label="Title"><input name="title" defaultValue={dialog.course?.title} required maxLength="120" autoComplete="off" /></Field>
          <Field label="Department">
            <select name="department_id" required defaultValue={dialog.course?.department_id ?? ''}><option value="" disabled>Choose a department</option><DepartmentOptions departments={departments} /></select>
          </Field>
        </FormModal>
      )}
      {dialog?.type === 'people' && <CoursePeople course={dialog.course} students={students} faculty={faculty} departments={departments} enrollments={enrollments} onSave={savePeople} onClose={close} />}
      {dialog?.type === 'delete' && <FormModal danger title={`Delete ${dialog.course.code}?`} description={`“${dialog.course.title}” will be removed. Courses with attendance or marks are kept.`} submitLabel="Delete course" onSubmit={deleteCourse} onClose={close} />}
      {dialog?.type === 'department' && (
        <FormModal title="Add department" submitLabel="Add department" onSubmit={addDepartment} onClose={close}>
          <Field label="Department name"><input name="name" required maxLength="100" autoComplete="off" /></Field>
          <Field label="Short code" hint="For example, EE"><input name="code" required maxLength="20" autoComplete="off" /></Field>
        </FormModal>
      )}
    </>
  )
}
