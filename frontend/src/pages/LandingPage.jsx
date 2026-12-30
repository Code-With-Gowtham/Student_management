import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import overview from '../assets/overview.png'
import register from '../assets/register.png'
import { Icon } from '../ui'

const FEATURES = [
  ['alert', 'Spot low attendance early', 'Anyone below 75% appears on the staff overview, and students see their own rate for each course.'],
  ['marks', 'Marks without the paperwork', 'Enter results student after student. Impossible scores are refused and mistakes can be corrected.'],
  ['assistant', 'Ask in plain English', 'The college’s own AI assistant answers from the records each person may see, and shows its sources.'],
  ['report', 'Report cards ready to print', 'Exams become grades and a grade point average, on one page to print or save as PDF.'],
  ['download', 'Works with your spreadsheets', 'Import a whole class from a spreadsheet, and export any list as a CSV file that opens in Excel.'],
  ['lock', 'Private by default', 'Students open only their own records, and faculty change only the courses they teach.'],
]

const ROLES = [
  ['Students', ['Attendance rate for each course', 'Marks as soon as they are entered', 'A report card to print or save']],
  ['Faculty', ['A register for the whole class', 'Marks they can enter and correct', 'Students who need a follow-up']],
  ['Administrators', ['Accounts, one by one or imported', 'Who teaches and takes each course', 'Password resets in two clicks']],
]

const QUESTIONS = [
  ['How do I get an account?', 'Your college administrator creates it and gives you a username and a temporary password. There is no public sign-up.'],
  ['I forgot my password. What now?', 'Ask your administrator to reset it. You will get a new temporary password, which you can change under My account.'],
  ['Can other students see my marks?', 'No. Students can see only their own attendance and marks. Faculty and administrators can see everyone’s.'],
  ['What happens if attendance is marked wrongly?', 'Faculty can open the same course and date, change the status and save again. The record is corrected, not duplicated.'],
]

export default function LandingPage() {
  useEffect(() => { document.title = 'Vertex Engineering · Attendance, marks and records' }, [])

  return (
    <div className="landing">
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="landing-nav">
        <Link className="brand" to="/"><span className="brand-mark" aria-hidden="true">VE</span>Vertex Engineering</Link>
        <nav aria-label="Main"><a href="#features">Features</a><a href="#roles">Who it’s for</a><a href="#questions">Questions</a></nav>
        <Link className="button button-primary" to="/login">Sign in</Link>
      </header>

      <main id="main" tabIndex="-1">
        <section className="hero">
          <h1>Attendance, marks and records, finally in one place</h1>
          <p>Faculty take the register for a whole class at once, students follow their own progress, and the college office stays in control.</p>
          <div className="hero-actions"><Link className="button button-primary" to="/login">Sign in to your college</Link><a className="button" href="#features">See what it does</a></div>
          <figure className="frame"><img src={overview} width="1280" height="800" alt="The staff overview, with attendance by day, students with low attendance and the latest marks" /><figcaption>The staff overview, shown with sample data</figcaption></figure>
        </section>

        <section className="spotlight" id="features">
          <div>
            <h2>One screen for the whole class</h2>
            <p>Choose a course and date, mark everyone present, then change the few who are absent or late. Save once and it’s done.</p>
            <ul>{['Opens on today’s date', 'Shows what is still unsaved', 'Saving again corrects the record'].map((text) => <li key={text}><Icon name="check" />{text}</li>)}</ul>
          </div>
          <figure className="frame"><img src={register} width="1280" height="800" loading="lazy" alt="The class register, with Present, Absent and Late buttons beside each student" /></figure>
        </section>

        <section className="features">
          {FEATURES.map(([icon, title, text]) => <article key={title}><Icon name={icon} /><h3>{title}</h3><p>{text}</p></article>)}
        </section>

        <section className="roles" id="roles">
          <h2>Everyone sees what they need</h2>
          <div>{ROLES.map(([role, items]) => <article className="card" key={role}><h3>{role}</h3><ul>{items.map((item) => <li key={item}><Icon name="check" />{item}</li>)}</ul></article>)}</div>
        </section>

        <section className="questions" id="questions">
          <h2>Common questions</h2>
          <div>{QUESTIONS.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}</div>
        </section>

        <section className="closing"><h2>Ready for your next class?</h2><Link className="button" to="/login">Sign in</Link></section>
      </main>
      <footer className="landing-footer"><span>Vertex Engineering College</span><span>Student management system</span></footer>
    </div>
  )
}
