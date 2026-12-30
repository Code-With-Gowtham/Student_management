import { useState } from 'react'
import { DepartmentOptions, FormModal } from '../ui'

const toggle = (set, id) => {
  const next = new Set(set)
  if (!next.delete(id)) next.add(id)
  return next
}

const Choice = ({ person, detail, checked, onChange }) => (
  <label className="check"><input type="checkbox" checked={checked} onChange={onChange} /><span>{person.name}<small>{detail}</small></span></label>
)

// Chooses who teaches a course and who takes it.
export default function CoursePeople({ course, students, faculty, departments, enrollments, onSave, onClose }) {
  const [teaching, setTeaching] = useState(() => new Set(course.faculty_ids))
  const [taking, setTaking] = useState(() => new Set(enrollments.filter((row) => row.course_id === course.id).map((row) => row.student_id)))
  const [department, setDepartment] = useState(String(course.department_id))
  const [year, setYear] = useState('')
  const [query, setQuery] = useState('')

  const wanted = query.trim().toLowerCase()
  const shown = students.filter((student) => (
    (!department || student.department_id === Number(department)) && (!year || student.year === Number(year))
    && `${student.name} ${student.register_number}`.toLowerCase().includes(wanted)
  ))
  const allShown = shown.length > 0 && shown.every((student) => taking.has(student.id))
  const toggleShown = () => {
    const next = new Set(taking)
    shown.forEach((student) => (allShown ? next.delete(student.id) : next.add(student.id)))
    setTaking(next)
  }

  return (
    <FormModal title={`People in ${course.code}`} description={course.title} submitLabel="Save people" onClose={onClose} onSubmit={() => onSave({ faculty_ids: [...teaching], student_ids: [...taking] })}>
      <fieldset className="picker">
        <legend>Taught by</legend>
        <div className="check-list">
          {faculty.map((member) => <Choice key={member.id} person={member} detail={`${member.designation} · ${member.department?.code}`} checked={teaching.has(member.id)} onChange={() => setTeaching(toggle(teaching, member.id))} />)}
          {!faculty.length && <p className="hint">Add faculty members first.</p>}
        </div>
      </fieldset>
      <fieldset className="picker">
        <legend>Students ({taking.size} enrolled)</legend>
        <div className="picker-filters">
          <input type="search" aria-label="Search students" placeholder="Search students" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }} />
          <select aria-label="Student department" value={department} onChange={(event) => setDepartment(event.target.value)}><option value="">All departments</option><DepartmentOptions departments={departments} /></select>
          <select aria-label="Student year" value={year} onChange={(event) => setYear(event.target.value)}><option value="">All years</option>{[...new Set(students.map((student) => student.year))].sort().map((value) => <option key={value} value={value}>Year {value}</option>)}</select>
        </div>
        <button type="button" className="button button-small" onClick={toggleShown} disabled={!shown.length}>{allShown ? 'Clear' : 'Select'} all {shown.length} shown</button>
        <div className="check-list">
          {shown.map((student) => <Choice key={student.id} person={student} detail={`${student.register_number} · Year ${student.year} ${student.section}`} checked={taking.has(student.id)} onChange={() => setTaking(toggle(taking, student.id))} />)}
          {!shown.length && <p className="hint">{students.length ? 'No students match these filters.' : 'Add students first.'}</p>}
        </div>
      </fieldset>
    </FormModal>
  )
}
