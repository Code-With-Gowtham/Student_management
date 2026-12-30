import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp, useArrival, useLoad } from '../api'
import { CredentialsModal, DataTable, DepartmentOptions, Field, FormModal, LoadError, Loading, PageHeader, Person } from '../ui'
import ImportStudents from './ImportStudents'

// Students and faculty share the same flow: list, add, reset password, remove.
function PeoplePage({ path, title, noun, description, columns, searchText, searchLabel, removeWarning, fields, Import }) {
  const { api, isAdmin, isStaff, notify } = useApp()
  const { data, error, reload } = useLoad(path, 'departments')
  const [department, setDepartment] = useState('')
  const [dialog, setDialog] = useState(null)
  const [search, setSearch] = useState({})
  const close = () => setDialog(null)
  useArrival((arrival) => {
    if (arrival.add && isAdmin) setDialog({ type: 'add' })
    if (arrival.query) setSearch({ query: arrival.query, key: Date.now() })
  })

  const toPayload = (values) => {
    const payload = { ...values, department_id: Number(values.department_id) }
    if (values.year) payload.year = Number(values.year)
    return payload
  }
  const add = async (values) => {
    const result = await api.post(path, toPayload(values))
    setDialog({ type: 'credentials', name: values.name, account: result.account })
    reload()
  }
  const edit = async (values) => {
    await api.put(`${path}/${dialog.person.id}`, toPayload(values))
    notify(`${values.name} was updated.`)
    close()
    reload()
  }
  const reset = async () => {
    const account = await api.post(`users/${dialog.person.user_id}/reset-password`)
    setDialog({ type: 'credentials', name: dialog.person.name, account })
  }
  const remove = async () => {
    await api.delete(`${path}/${dialog.person.id}`)
    notify(`${dialog.person.name} was removed.`)
    close()
    reload()
  }

  const actions = {
    label: 'Actions',
    action: true,
    render: (person) => (
      <span className="row-actions">
        <button className="button button-small" onClick={() => setDialog({ type: 'edit', person })} aria-label={`Edit ${person.name}`}>Edit</button>
        <button className="button button-small button-quiet" onClick={() => setDialog({ type: 'reset', person })} aria-label={`Reset password for ${person.name}`}>Password</button>
        <button className="button button-small button-quiet button-remove" onClick={() => setDialog({ type: 'remove', person })} aria-label={`Remove ${person.name}`}>Remove</button>
      </span>
    ),
  }
  const [people, departments] = data || [[], []]
  const shown = department ? people.filter((person) => person.department_id === Number(department)) : people

  return (
    <>
      <PageHeader title={title} description={description}>
        {isAdmin && Import && <button className="button" onClick={() => setDialog({ type: 'import' })} disabled={!data}>Import</button>}
        {isAdmin && <button className="button button-primary" onClick={() => setDialog({ type: 'add' })} disabled={!data}>Add {noun}</button>}
      </PageHeader>
      {error ? <LoadError error={error} onRetry={reload} /> : !data ? <Loading /> : (
        <DataTable
          key={search.key}
          initialQuery={search.query}
          label={title}
          exportName={isStaff && path}
          columns={isAdmin ? [...columns, actions] : columns}
          rows={shown}
          searchText={searchText}
          searchLabel={searchLabel}
          emptyTitle={`No ${title.toLowerCase()} here yet`}
          emptyText={isAdmin ? `Use “Add ${noun}” to create one.` : 'An administrator can add them.'}
        >
          <select aria-label="Filter by department" value={department} onChange={(event) => setDepartment(event.target.value)}>
            <option value="">All departments</option>
            <DepartmentOptions departments={departments} />
          </select>
        </DataTable>
      )}

      {(dialog?.type === 'add' || dialog?.type === 'edit') && (
        <FormModal
          title={dialog.person ? `Edit ${dialog.person.name}` : `Add ${noun}`}
          description={dialog.person ? 'Their username stays the same.' : 'A login is created automatically and shown next.'}
          submitLabel={dialog.person ? 'Save changes' : `Add ${noun}`}
          onSubmit={dialog.person ? edit : add}
          onClose={close}
        >
          {fields(dialog.person || {})}
          <Field label="Department">
            <select name="department_id" required defaultValue={dialog.person?.department_id ?? ''}><option value="" disabled>Choose a department</option><DepartmentOptions departments={departments} /></select>
          </Field>
        </FormModal>
      )}
      {dialog?.type === 'reset' && <FormModal title={`Reset password for ${dialog.person.name}?`} description="Their current password will stop working and they will be signed out everywhere." submitLabel="Reset password" onSubmit={reset} onClose={close} />}
      {dialog?.type === 'remove' && <FormModal danger title={`Remove ${dialog.person.name}?`} description={removeWarning} submitLabel={`Remove ${noun}`} onSubmit={remove} onClose={close} />}
      {dialog?.type === 'import' && <Import onClose={close} onImported={reload} />}
      {dialog?.type === 'credentials' && <CredentialsModal name={dialog.name} account={dialog.account} onClose={close} />}
    </>
  )
}

const departmentColumn = { label: 'Department', render: (person) => person.department?.name || '—' }

export const StudentsPage = () => (
  <PeoplePage
    path="students"
    Import={ImportStudents}
    title="Students"
    noun="student"
    description="Everyone enrolled at the college."
    searchLabel="Search name, register number or email"
    searchText={(student) => `${student.name} ${student.register_number} ${student.email}`}
    removeWarning="This deletes their login, attendance and marks. It cannot be undone."
    columns={[
      { label: 'Student', render: (student) => <Link className="person-link" to={`/students/${student.id}/report`} title="Open report card"><Person name={student.name} detail={student.email} /></Link>, text: (student) => student.name },
      { label: 'Register no.', render: (student) => <span className="code">{student.register_number}</span>, text: (student) => student.register_number },
      departmentColumn,
      { label: 'Year', render: (student) => `${student.year} · ${student.section}` },
    ]}
    fields={(student) => (
      <>
        <Field label="Full name"><input name="name" defaultValue={student.name} required maxLength="120" autoComplete="off" /></Field>
        <Field label="Register number" hint="For example, STU-2026-001"><input name="register_number" defaultValue={student.register_number} required maxLength="38" autoComplete="off" /></Field>
        <Field label="Email"><input name="email" defaultValue={student.email} type="email" required maxLength="120" autoComplete="off" /></Field>
        <Field label="Year"><input name="year" type="number" min="1" max="8" defaultValue={student.year ?? 1} required /></Field>
        <Field label="Section"><input name="section" defaultValue={student.section ?? 'A'} required maxLength="10" /></Field>
      </>
    )}
  />
)

export function FacultyPage() {
  const { isStaff } = useApp()
  return (
    <PeoplePage
      path="faculty"
      title="Faculty"
      noun="faculty member"
      description="The teaching team, by department."
      searchLabel="Search name or designation"
      searchText={(member) => `${member.name} ${member.designation}`}
      removeWarning="This deletes their login. It cannot be undone."
      columns={[
        { label: 'Faculty member', render: (member) => <Person name={member.name} detail={isStaff && member.user?.username} />, text: (member) => member.name },
        { label: 'Designation', render: (member) => member.designation },
        departmentColumn,
      ]}
      fields={(member) => (
        <>
          <Field label="Full name"><input name="name" defaultValue={member.name} required maxLength="38" autoComplete="off" /></Field>
          <Field label="Designation" hint="For example, Senior Lecturer"><input name="designation" defaultValue={member.designation} required maxLength="80" autoComplete="off" /></Field>
        </>
      )}
    />
  )
}
