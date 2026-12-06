import os

os.environ["INTERNAL_SECRET"] = "test-secret"
os.environ["GROQ_API_KEY"] = "gsk_test"

from fastapi.testclient import TestClient  # noqa: E402

import app.agents.general as general_mod  # noqa: E402
import app.agents.orchestrator as orch_mod  # noqa: E402
import app.agents.router as router_mod  # noqa: E402
import app.agents.symptom as symptom_mod  # noqa: E402
from app.config import settings  # noqa: E402
from app.groq_client import GroqError  # noqa: E402
from app.main import app  # noqa: E402

settings.cache_clear()
client = TestClient(app)
H = {"X-Internal-Secret": "test-secret"}


def _base_turn(**overrides):
    return {
        "lang": "en",
        "mode": "simple",
        "input": "hello",
        "history": [],
        "patient_context": "Family doctor: Dr. Rao",
        "medicines": [{"id": "m1", "name": "Amlodipine", "purpose": "BP", "dose": "5 mg", "times": ["09:00"]}],
        "today": [{"medicine_id": "m1", "name": "Amlodipine", "purpose": "BP", "part": "morning", "state": "DUE"}],
        "agent": None,
        "state": {},
        **overrides,
    }


def _sym_out(**overrides):
    return {
        "action": "answer",
        "new_topic": False,
        "question": None,
        "first_aid": ["Drink plenty of water.", "Rest well."],
        "mention_own_medicine": False,
        "severity": "NOT_SERIOUS",
        "doctor_type": None,
        "when": "if not better in two days",
        "warning_signs": "If breathing is hard, go to hospital at once.",
        "confidence": 0.9,
        "facts": ["fever since morning"],
        "doctor_summary": ["Fever since morning"],
        "suggestion": None,
        **overrides,
    }


def test_router_error_falls_back_to_general(monkeypatch):
    def boom(*_a, **_kw):
        raise GroqError("timeout")

    monkeypatch.setattr(router_mod, "groq_json", boom)
    monkeypatch.setattr(general_mod, "groq_json", lambda *_a, **_kw: {"reply": "Hello. How can I help you?"})
    r = client.post("/v1/turn", json=_base_turn(input="hello"), headers=H)
    assert r.status_code == 200
    assert r.json()["reply"] == "Hello. How can I help you?"
    assert r.json()["agent"] is None


def test_fever_first_aid_answers_directly(monkeypatch):
    monkeypatch.setattr(orch_mod, "route", lambda _x: "symptom")
    monkeypatch.setattr(symptom_mod, "groq_json", lambda *_a, **_kw: _sym_out())
    r = client.post("/v1/turn", json=_base_turn(input="I have a high fever. Can you give me first aid?"), headers=H)
    assert r.status_code == 200
    body = r.json()
    assert "Drink plenty of water" in body["reply"]
    assert body["camera"] is None
    assert body["agent"] == "symptom"
    assert body["state"]["complaint"] == "I have a high fever. Can you give me first aid?"
    assert body["state"]["facts"] == ["fever since morning"]
    assert "Drink plenty of water." in body["state"]["advice_given"]
    assert body["state"]["awaiting"] is None


def test_ask_with_two_questions_asked_forces_answer(monkeypatch):
    monkeypatch.setattr(orch_mod, "route", lambda _x: "symptom")
    monkeypatch.setattr(
        symptom_mod,
        "groq_json",
        lambda *_a, **_kw: _sym_out(action="ask", question="Any rash?"),
    )
    r = client.post(
        "/v1/turn",
        json=_base_turn(input="still hurting", agent="symptom", state={"complaint": "fever", "questions_asked": 2, "awaiting": "answer"}),
        headers=H,
    )
    assert r.status_code == 200
    body = r.json()
    assert "Any rash?" not in body["reply"]
    assert body["agent"] == "symptom"
    assert body["state"]["awaiting"] is None


def test_new_topic_resets_old_complaint(monkeypatch):
    monkeypatch.setattr(orch_mod, "route", lambda _x: "symptom")
    monkeypatch.setattr(
        symptom_mod,
        "groq_json",
        lambda *_a, **_kw: _sym_out(action="ask", new_topic=True, question="Did you fall?", first_aid=["Rest your knee."]),
    )
    r = client.post(
        "/v1/turn",
        json=_base_turn(input="My knee is swollen", agent="symptom", state={"complaint": "fever", "questions_asked": 2, "awaiting": "answer"}),
        headers=H,
    )
    assert r.status_code == 200
    body = r.json()
    assert body["agent"] == "symptom"
    assert body["state"]["complaint"] == "My knee is swollen"
    assert body["state"]["questions_asked"] == 1


def test_first_aid_drops_only_drug_step(monkeypatch):
    monkeypatch.setattr(orch_mod, "route", lambda _x: "symptom")
    monkeypatch.setattr(
        symptom_mod,
        "groq_json",
        lambda *_a, **_kw: _sym_out(first_aid=["Take paracetamol", "Drink water."]),
    )
    r = client.post("/v1/turn", json=_base_turn(input="mild fever"), headers=H)
    assert r.status_code == 200
    reply = r.json()["reply"]
    assert "Drink water." in reply
    assert "paracetamol" not in reply.lower()


def test_action_ask_includes_first_aid_and_question(monkeypatch):
    monkeypatch.setattr(orch_mod, "route", lambda _x: "symptom")
    monkeypatch.setattr(
        symptom_mod,
        "groq_json",
        lambda *_a, **_kw: _sym_out(action="ask", question="Did you fall?", first_aid=["Rest your knee."]),
    )
    r = client.post("/v1/turn", json=_base_turn(input="my knee hurts"), headers=H)
    assert r.status_code == 200
    body = r.json()
    assert "Rest your knee." in body["reply"]
    assert "Did you fall?" in body["reply"]
    assert body["state"]["awaiting"] == "answer"


def test_symptom_low_confidence_escalates_to_emergency(monkeypatch):
    monkeypatch.setattr(orch_mod, "route", lambda _x: "symptom")
    monkeypatch.setattr(
        symptom_mod,
        "groq_json",
        lambda *_a, **_kw: _sym_out(severity="SEE_DOCTOR", confidence=0.4, doctor_type="bone doctor", when="today"),
    )
    r = client.post("/v1/turn", json=_base_turn(input="my knee hurts"), headers=H)
    assert r.status_code == 200
    assert r.json()["severity"] == "EMERGENCY"
    assert r.json()["risk"] == "CRITICAL"


def test_medicine_advice_no_camera_and_books(monkeypatch):
    monkeypatch.setattr(orch_mod, "route", lambda _x: "medicine_advice")
    r = client.post("/v1/turn", json=_base_turn(input="which medicine for pain"), headers=H)
    assert r.status_code == 200
    body = r.json()
    assert body["camera"] is None
    assert body["confirm"]["action"] == "book"
    assert "paracetamol" not in body["reply"].lower()


def test_orchestrator_ignores_awaiting_strip_when_user_speaks(monkeypatch):
    monkeypatch.setattr(orch_mod, "route", lambda _x: "symptom")
    monkeypatch.setattr(symptom_mod, "groq_json", lambda *_a, **_kw: _sym_out(first_aid=["Rest well."]))
    r = client.post(
        "/v1/turn",
        json=_base_turn(input="It hurts", agent="medicine", state={"awaiting": "strip"}),
        headers=H,
    )
    assert r.status_code == 200
    body = r.json()
    assert body["camera"] is None
    assert "Rest well." in body["reply"]


def test_medicine_schedule_summarizes_today(monkeypatch):
    monkeypatch.setattr(orch_mod, "route", lambda _x: "medicine_schedule")
    r = client.post("/v1/turn", json=_base_turn(input="did I take my tablets"), headers=H)
    assert r.status_code == 200
    assert r.json()["camera"] is None
    assert "BP" in r.json()["reply"]


def test_medicine_identify_opens_strip_camera(monkeypatch):
    monkeypatch.setattr(orch_mod, "route", lambda _x: "medicine_identify")
    r = client.post("/v1/turn", json=_base_turn(input="what is this tablet"), headers=H)
    assert r.status_code == 200
    assert r.json()["camera"] == "STRIP"


def test_medicine_match_with_due_dose_mentions_purpose():
    r = client.post(
        "/v1/turn",
        json=_base_turn(
            input="",
            camera_result={"kind": "STRIP", "status": "match", "medicine_id": "m1"},
        ),
        headers=H,
    )
    assert r.status_code == 200
    body = r.json()
    assert "BP" in body["reply"]
    assert body["camera"] is None


def test_medicine_unsure_never_says_yes():
    r = client.post(
        "/v1/turn",
        json=_base_turn(
            input="",
            camera_result={"kind": "STRIP", "status": "unsure"},
        ),
        headers=H,
    )
    assert r.status_code == 200
    low = r.json()["reply"].lower()
    assert "yes" not in low
    assert "this is your" not in low


def test_booking_tail_survives_simplify_and_long_first_aid(monkeypatch):
    monkeypatch.setattr(orch_mod, "route", lambda _x: "symptom")
    monkeypatch.setattr(orch_mod, "simplify", lambda _r, _l: "Yes, book Dr. Rao.")
    monkeypatch.setattr(
        symptom_mod,
        "groq_json",
        lambda *_a, **_kw: _sym_out(
            severity="SEE_DOCTOR",
            first_aid=[
                "Rest your knee on a soft pillow today.",
                "Put a cool wet cloth on the swelling gently.",
                "Do not massage or press the painful joint.",
                "Drink plenty of clean water through the day.",
                "Keep your leg raised while sitting down.",
            ],
        ),
    )
    r = client.post("/v1/turn", json=_base_turn(input="my knee is swollen"), headers=H)
    assert r.status_code == 200
    assert r.json()["reply"].endswith("Shall I book Dr. Rao?")
    assert r.json()["reply"] == "Yes, book Dr. Rao. Shall I book Dr. Rao?"


def test_first_aid_steps_are_punctuated(monkeypatch):
    monkeypatch.setattr(orch_mod, "route", lambda _x: "symptom")
    monkeypatch.setattr(
        symptom_mod,
        "groq_json",
        lambda *_a, **_kw: _sym_out(first_aid=["Drink water", "Rest"], warning_signs=None, when=None),
    )
    r = client.post("/v1/turn", json=_base_turn(input="mild fever"), headers=H)
    assert r.status_code == 200
    assert "Drink water. Rest." in r.json()["reply"]


def test_followup_does_not_repeat_previous_advice(monkeypatch):
    monkeypatch.setattr(orch_mod, "route", lambda _x: "symptom")
    monkeypatch.setattr(
        symptom_mod,
        "groq_json",
        lambda *_a, **_kw: _sym_out(first_aid=["Drink plenty of water.", "Gargle with warm salt water."], warning_signs=None, when=None),
    )
    r = client.post(
        "/v1/turn",
        json=_base_turn(
            input="I have cough too",
            agent="symptom",
            state={"complaint": "fever", "advice_given": ["Drink plenty of water."], "awaiting": None},
        ),
        headers=H,
    )
    assert r.status_code == 200
    reply = r.json()["reply"]
    assert "Gargle with warm salt water." in reply
    assert "Drink plenty of water." not in reply


def test_see_doctor_without_family_doctor_has_no_booking_offer(monkeypatch):
    monkeypatch.setattr(orch_mod, "route", lambda _x: "symptom")
    monkeypatch.setattr(
        symptom_mod,
        "groq_json",
        lambda *_a, **_kw: _sym_out(severity="SEE_DOCTOR", when="today", warning_signs=None),
    )
    r_no = client.post("/v1/turn", json=_base_turn(input="my knee hurts", patient_context=""), headers=H)
    assert r_no.status_code == 200
    assert r_no.json()["confirm"] is None
    assert "Please see a doctor" in r_no.json()["reply"]

    r_yes = client.post("/v1/turn", json=_base_turn(input="my knee hurts", patient_context="Family doctor: Dr. Rao"), headers=H)
    assert r_yes.status_code == 200
    assert r_yes.json()["confirm"]["action"] == "book"


def test_question_with_drug_word_is_dropped_and_answered(monkeypatch):
    monkeypatch.setattr(orch_mod, "route", lambda _x: "symptom")
    monkeypatch.setattr(
        symptom_mod,
        "groq_json",
        lambda *_a, **_kw: _sym_out(action="ask", question="Did you take paracetamol?", warning_signs=None, when=None),
    )
    r = client.post("/v1/turn", json=_base_turn(input="I have fever"), headers=H)
    assert r.status_code == 200
    body = r.json()
    assert "paracetamol" not in body["reply"].lower()
    assert "?" not in body["reply"]
    assert body["state"]["awaiting"] is None
