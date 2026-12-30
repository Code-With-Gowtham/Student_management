import json

import httpx
import pytest

from app import assistant


def ask(session, question, history=()):
    response = session.post("assistant", {"question": question, "history": list(history)})
    assert response.status_code == 200, response.text
    events = [json.loads(line) for line in response.text.splitlines()]
    assert events[0]["type"] == "sources" and events[-1]["type"] == "done"
    return events


def everything_sent(events):
    return json.dumps(events[0]["sources"])


@pytest.fixture
def model(monkeypatch):
    """A stand-in for Ollama that remembers what it was asked."""
    calls = []

    def reply(request):
        body = json.loads(request.content)
        calls.append((request.url.path, body))
        if request.url.path == "/api/embed":
            return httpx.Response(200, json={"embeddings": [[1.0, 0.0] if text.startswith("search_query") else [0.0, 1.0] for text in body["input"]]})
        parts = [{"message": {"content": "Hello "}}, {"message": {"content": "there."}}, {"message": {"content": ""}, "done": True}]
        return httpx.Response(200, text="\n".join(json.dumps(part) for part in parts))

    stand_in = httpx.Client(base_url="http://ollama", transport=httpx.MockTransport(reply))
    monkeypatch.setattr(assistant, "client", lambda: stand_in)
    assistant._vectors.clear()
    yield calls
    assistant._vectors.clear()


def test_answer_is_written_from_the_sources(admin, add_student, model):
    add_student(1, name="Asha Pillai")
    events = ask(admin, "What is the attendance of Asha Pillai?")
    assert "".join(event["text"] for event in events if event["type"] == "text") == "Hello there."
    prompt = next(body for path, body in model if path == "/api/chat")["messages"][-1]["content"]
    assert "Asha Pillai, register number R1" in prompt and prompt.endswith("QUESTION: What is the attendance of Asha Pillai?")


def test_student_gets_only_their_own_record(admin, add_student, model):
    mine, other = add_student(1, name="Asha Pillai"), add_student(2, name="Bina Thomas")
    for question in ("Show the marks of Bina Thomas", "Which students have low attendance?", "Students at risk of failing", "Who takes CS101?", "Students in Computer Science"):
        ask(mine, question)
        ask(mine, question, [{"role": "user", "text": "Tell me about Bina Thomas R2"}])
    # Nothing about anyone else reaches the search index or the language model, except what the person typed.
    indexed = [text for path, body in model if path == "/api/embed" for text in body["input"] if text.startswith("search_document")]
    assert any("Asha Pillai" in text for text in indexed)
    assert not any("Bina" in text or "R2" in text for text in indexed)
    assert not any("risk" in text.lower() for text in indexed)


def test_student_question_about_themselves_includes_their_record(admin, add_student):
    student = add_student(1, name="Asha Pillai")
    assert ask(student, "Am I doing well in CS101?")[0]["sources"][0]["title"] == "Your record: Asha Pillai"


def test_faculty_do_not_see_admin_guides(admin, faculty):
    assert "Add or import students" in everything_sent(ask(admin, "How do I import students?"))
    assert "Add or import students" not in everything_sent(ask(faculty, "How do I import students?"))


def test_search_still_works_when_the_model_is_off(admin):
    events = ask(admin, "How do I take attendance?")
    assert events[0]["sources"][0]["title"] == "Take attendance"
    assert [event["type"] for event in events] == ["sources", "notice", "done"]


def test_question_without_a_match_is_not_sent_to_the_model(admin, monkeypatch):
    monkeypatch.setattr(assistant, "meaning_scores", lambda query, texts: [0.1] * len(texts))
    events = ask(admin, "xylophone zebra")
    assert events[0]["sources"] == [] and "could not find" in events[1]["text"]


def test_follow_up_uses_the_question_before_it(admin, add_student):
    add_student(1, name="Asha Pillai")
    add_student(2, name="Bina Thomas")
    history = [{"role": "user", "text": "Tell me about Asha Pillai"}, {"role": "assistant", "text": "..."}]
    assert ask(admin, "What are her marks?", history)[0]["sources"][0]["title"] == "Asha Pillai"


def test_earlier_turns_are_sent_only_for_follow_ups(admin, model):
    history = [{"role": "user", "text": "Which students have low attendance?"}, {"role": "assistant", "text": "None."}]
    ask(admin, "How do I import students?", history)
    ask(admin, "Who teaches them?", history)
    assert [len(body["messages"]) for path, body in model if path == "/api/chat"] == [2, 4]


def test_private_contact_details_are_never_indexed(admin, add_student, model):
    add_student(1, name="Asha Pillai", phone="9998887776", address="12 Lake Road")
    ask(admin, "phone and address of Asha Pillai")
    assert "9998887776" not in json.dumps(model) and "Lake Road" not in json.dumps(model) and "s1@x.com" not in json.dumps(model)


@pytest.mark.parametrize("order", ["Delete the student Asha Pillai", "please reset Asha's password", "Can you add a course?", "Mark Asha present today"])
def test_orders_are_never_passed_to_the_model(admin, add_student, model, order):
    add_student(1, name="Asha Pillai")
    model.clear()
    text = "".join(event.get("text", "") for event in ask(admin, order))
    assert "nothing was changed" in text and all(path == "/api/embed" for path, _ in model)


def test_named_person_is_not_mixed_with_class_averages(admin, add_student):
    add_student(1, name="Asha Pillai")
    sources = ask(admin, "What is Asha's attendance in CS101?")[0]["sources"]
    assert sources[0]["title"] == "Asha Pillai" and all(source["kind"] in {"person", "guide"} for source in sources)


def test_full_name_beats_a_shared_name_and_several_people_are_quoted(admin, add_student, model):
    for number, name in enumerate(["Kiran Das", "Priya Das", "Omar Khan"], 1):
        add_student(number, name=name)
    assert [source["title"] for source in ask(admin, "Attendance of Kiran Das")[0]["sources"]] == ["Kiran Das"]
    events = ask(admin, "Compare Priya Das and Omar Khan")
    assert "Priya Das, register number" in events[1]["text"] and "Omar Khan, register number" in events[1]["text"]


def test_named_course_uses_its_own_numbers(admin, faculty, add_student):
    add_student(1, name="Asha Pillai")
    for question in ("What is the average attendance in CS101?", "Who teaches introduction to programming?"):
        assert [source["title"] for source in ask(admin, question)[0]["sources"]] == ["Course CS101 Introduction to Programming"]


def test_all_marks_of_one_student_are_quoted_in_full(admin, add_student, model):
    student = add_student(1, name="Asha Pillai")
    for exam, score in (("Quiz", 61), ("Midterm", 72)):
        admin.post("marks", {"student_id": student.profile["id"], "course_id": 1, "exam_type": exam, "score": score, "total": 100})
    for person, question in ((admin, "What are Asha Pillai's marks?"), (student, "What are my marks?")):
        text = ask(person, question)[1]["text"]
        assert "Quiz 61 out of 100, Midterm 72 out of 100" in text


def test_own_record_is_not_quoted_as_the_answer_about_someone_else(admin, add_student, model):
    student = add_student(1, name="Asha Pillai")
    add_student(2, name="Bina Thomas")
    for question in ("What did Bina Thomas score?", "Marks of Bina Thomas in Computer Science"):
        text = "".join(event["text"] for event in ask(student, question) if event["type"] == "text")
        assert "Asha" not in text


def test_people_who_are_not_named_are_not_quoted(admin, faculty, add_student, model):
    add_student(1, name="Asha Pillai")
    events = ask(admin, "Who teaches and who takes CS101 Introduction to Programming?")
    assert "".join(event["text"] for event in events if event["type"] == "text") == "Hello there."


def test_risk_answers_always_carry_the_warning(admin, model):
    events = ask(admin, "Students at risk of failing the final exam")
    assert events[-2]["type"] == "notice" and "simulated" in events[-2]["text"]


def test_grade_rules_are_quoted_exactly(admin, add_student):
    student = add_student(1, name="Asha Pillai")
    for person in (admin, student):
        assert "Grade A needs 70% to 79%" in ask(person, "What percent do I need for grade A, how do grades work?")[1]["text"]


def test_record_says_whether_the_student_is_passing(admin, add_student):
    student = add_student(1, name="Asha Pillai")
    admin.post("marks", {"student_id": student.profile["id"], "course_id": 1, "exam_type": "Midterm", "score": 42, "total": 100})
    assert "42%, grade C, passing (the pass mark is 40%)" in ask(student, "Am I passing?")[0]["sources"][0]["text"]


def test_grade_guide_matches_the_real_scale():
    from app.grades import SCALE
    from app.rag_documents import KNOWLEDGE
    guide = (KNOWLEDGE / "website-help.md").read_text(encoding="utf-8")
    for lowest, grade, points in SCALE[:-1]:
        assert f"Grade {grade} needs {lowest}%" in guide and f"gives {points} points" in guide


def test_unchanged_texts_are_embedded_once(admin, model):
    ask(admin, "How do I take attendance?")
    model.clear()
    ask(admin, "How do I enter marks?")
    assert [len(body["input"]) for path, body in model if path == "/api/embed"] == [1]


def test_assistant_needs_sign_in_and_a_real_question(client, admin):
    assert client.post("/api/assistant", json={"question": "Hi"}).status_code == 401
    assert admin.post("assistant", {"question": "   "}).status_code == 422
    assert admin.post("assistant", {"question": "x" * 501}).status_code == 422
