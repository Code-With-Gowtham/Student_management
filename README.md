# Vertex Engineering College OS

A full-stack web app that an engineering college can use to manage students, faculty, courses,
attendance, marks and report cards.

![Staff overview](docs/overview.png)

| Class register | Report card | Dark mode |
|---|---|---|
| ![Class register](docs/register.png) | ![Report card](docs/report.png) | ![Student list in dark mode](docs/students-dark.png) |

## What each role can do

| | Student | Faculty | Admin |
|---|---|---|---|
| See attendance and marks | Own only | Everyone | Everyone |
| View and print report cards | Own only | Everyone | Everyone |
| Ask the AI assistant | About own records | Everyone | Everyone |
| See which students may fail (ML prediction) | | Yes | Yes |
| Take attendance, enter, correct and delete marks | | Own courses | All courses |
| Search, sort and export lists to CSV | Search and sort | Yes | Yes |
| Add, edit and remove students, faculty and courses | | | Yes |
| Choose who teaches and who takes each course | | | Yes |
| Import students from a CSV file | | | Yes |
| Reset passwords | | | Yes |

## Highlights
- **Class register:** mark a whole class Present, Absent or Late, then save once. Saving again corrects the record.
- **Course enrolment:** each course has its own students and faculty, and registers list only that class.
- **Report cards:** exam marks become a percentage, a grade and a grade point average, ready to print or save as PDF.
- **Own AI assistant (RAG):** answers questions in plain English from the help guide and live records, and shows its
  sources. It runs on your own computer, so student data is not sent to an AI company.
- **Student risk prediction:** a machine learning model estimates who may fail the final exam, and shows why.
- **Student import:** the whole file is checked first, and problems are listed by row before anything is saved.
- **Quick search:** press Ctrl K to jump to any student, course, page or task.
- **Guided setup:** a new college sees the first steps on the overview until they are done.
- **Low attendance:** staff see which students are below 75%, and students see it for each course.
- **Secure accounts:** temporary passwords that must be replaced at first sign-in, a 15-minute block after five wrong
  passwords, bcrypt hashing, and sessions that end when a password changes.
- **Works anywhere:** phone, tablet and desktop layouts, light and dark mode, and keyboard access.

## Tech stack
- Frontend: React + Vite
- Backend: Python FastAPI
- Database: SQLite for local development, MySQL in production
- Authentication: JWT + bcrypt
- AI assistant: Ollama with `llama3.2:3b` and `nomic-embed-text`
- Risk prediction: scikit-learn

## Run backend

```bash
cd backend
python -m venv .venv
# Windows PowerShell
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Copy `backend/.env.example` to `backend/.env` and configure `DATABASE_URL`.
For production, also set `SECRET_KEY`, `ADMIN_PASSWORD`, and `CORS_ORIGINS`.
The API health endpoint is available at `/api/health` and verifies the database
connection before returning `status: ok`.

## Run frontend

```bash
cd frontend
npm install
npm run dev -- --host 0.0.0.0
```

## Add sample data

```bash
cd backend
python -m app.seed_demo            # 24 students, 4 faculty, attendance and marks
python -m app.seed_demo --remove   # takes the sample people and their records out again
```

The first command prints the sample usernames and one random password for all of them. It does nothing if the
database already has students or faculty, or if `ENVIRONMENT` is `production`.

## Import students

On the **Students** page, choose **Import** and download the template. It has these columns:
`name, register_number, email, department, year, section, courses`. Use department and course codes, and separate
several courses with a semicolon. After the import, download the usernames and temporary passwords. They are shown only once.

## How grades work

A course percentage is all marks scored divided by all marks available, so bigger exams count for more. The grade point
average is the plain average of the course points.

| Percent | 90+ | 80+ | 70+ | 60+ | 50+ | 40+ | Below 40 |
|---|---|---|---|---|---|---|---|
| Grade | O | A+ | A | B+ | B | C | F |
| Points | 10 | 9 | 8 | 7 | 6 | 5 | 0 |

The scale is in `backend/app/grades.py`.

## AI assistant (RAG)

The **Ask AI** page answers questions such as "Which CS students have low attendance?" or "How do I take attendance?".
RAG means retrieval-augmented generation:

1. **Retrieve:** the question is compared with help guides and live records in two ways: by keyword (BM25) and by
   meaning (embeddings). The two rankings are joined and the best four texts are kept.
2. **Augment:** those texts are put in the prompt, with the rule to answer only from them.
3. **Generate:** a small language model writes the answer. The sources are listed under it so it can be checked.

Grade rules, full lists of marks and comparisons of named people are quoted from the records word for word, because a
small model can drop or mix up numbers. Orders such as "delete this student" are refused before they reach the model.

**Privacy:** the documents are built for the person who asks. A student's search holds only their own record, so the model
never receives anyone else's. Emails, phone numbers and addresses are never included.

**Set it up** with [Ollama](https://ollama.com), which is free and needs no API key:

```bash
ollama pull llama3.2:3b        # writes the answers, about 2 GB
ollama pull nomic-embed-text   # searches by meaning, about 0.3 GB
```

Keep Ollama running next to the backend. Without it, the page still works as a keyword search and shows the closest matches.

| Setting in `backend/.env` | Default |
|---|---|
| `OLLAMA_URL` | `http://127.0.0.1:11434` |
| `ASSISTANT_MODEL` | `llama3.2:3b` |
| `ASSISTANT_EMBED_MODEL` | `nomic-embed-text` |

**Teach it more:** add a `.md` file to `backend/app/knowledge/`, for example with college rules. Start each topic with
`## ` and put `<!-- for: everyone -->` under it. Use `student`, `staff` or `admin` to limit who sees it.

**Limits:** a small model can still make mistakes. It answers questions only and cannot change records. Free hosting such as
Render's free plan does not have the memory for the model. Online, use a server that runs Ollama, and keep its port private.

## Student risk prediction

The **Student risk** page (staff only) estimates each student's chance of scoring below 40% in a course's final exam.

- **Model:** logistic regression, trained with scikit-learn. It is simple enough to explain every prediction.
- **Inputs:** attendance, late arrivals and marks before the final. Name, department, year and section are not used.
- **Output:** a chance, a level (High from 60%, Medium from 30%) and the facts that raised it.
- **When:** after 5 classes and one mark in the course, until a mark whose exam name starts with "Final" is entered.

**The included model learned from simulated students.** The link between attendance, marks and results in that data is our
own assumption, so its test scores say nothing about real students. Do not use it for real decisions until it is
trained on real results:

```bash
cd backend
pip install -r requirements-ml.txt
python -m app.train_risk                  # simulated students
python -m app.train_risk --from-database  # your own past final exams: at least 100, with 20 passes and 20 fails
```

Training keeps a quarter of the students aside for testing, compares the model with a plain "attendance below 75%" rule,
and saves everything in `backend/app/risk_model.json`. The live server reads that file and does not need scikit-learn.

## Run the tests

```bash
cd backend
pip install -r requirements-dev.txt
pytest
```

The tests use a temporary database, so they never touch your data.

## Project structure

```text
backend/app/main.py      API routes
backend/app/auth.py      Sign-in, tokens and roles
backend/app/models.py    Database tables
backend/app/schemas.py   Request and response validation
backend/app/grades.py    Grade scale and course results
backend/app/assistant.py AI assistant: search, prompt and answer
backend/app/rag_documents.py What the assistant may search, for each person
backend/app/knowledge/   Help guides the assistant reads
backend/app/risk.py      Student risk predictions
backend/app/train_risk.py Trains the risk model
backend/app/importer.py  Checks for imported students
backend/app/upgrade.py   Updates older databases at startup
backend/app/seed_demo.py Sample data
backend/tests/           API tests
frontend/src/App.jsx     Layout, menu and session
frontend/src/pages/      One file per screen
frontend/src/CommandMenu.jsx  Quick search
frontend/src/ui.jsx      Shared tables, dialogs and form fields
frontend/src/api.js      Server calls and formatting
```

## Default login (local development only)
- Username: admin
- Password: admin123, unless `ADMIN_PASSWORD` was set before the first startup

## Account onboarding

When an admin creates a student or faculty profile, the system creates a linked account.
The create confirmation displays the generated username and a random temporary password.
It is shown only once. If it is lost, an admin can use **Password** on the Students or
Faculty page to issue a new one. There is no public sign-up.

Students can view only their own profile, attendance, and marks. Faculty and admins can view all
records, but faculty can change only the courses they are assigned to.

At first sign-in, the account owner must replace the temporary password. Later changes are under **My account**.
Changing or resetting a password signs out that account's other sessions.

Only admins can remove students or faculty. Removing a student also removes their linked login,
attendance records, and marks.

## Notes
Wrong-password counts are kept in memory, so they reset when the server restarts and are not shared between
several server processes.

The backend uses SQLite only when `DATABASE_URL` is not configured. The included
production configuration uses MySQL through `mysql+pymysql`.

The frontend reads `VITE_API_URL` from its environment. Copy
`frontend/.env.example` to `frontend/.env` for local development, and set it to
the deployed API URL for a production build.
