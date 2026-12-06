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


def test_router_error_falls_back_to_general(monkeypatch):
    def boom(*_a, **_kw):
        raise GroqError("timeout")

    monkeypatch.setattr(router_mod, "groq_json", boom)
    monkeypatch.setattr(general_mod, "groq_json", lambda *_a, **_kw: {"reply": "Hello. How can I help you?"})
    r = client.post("/v1/turn", json=_base_turn(input="hello"), headers=H)
    assert r.status_code == 200
    assert r.json()["reply"] == "Hello. How can I help you?"
    assert r.json()["agent"] is None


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


def test_symptom_low_confidence_escalates_to_emergency(monkeypatch):
    monkeypatch.setattr(orch_mod, "route", lambda _x: "symptom")
    monkeypatch.setattr(
        symptom_mod,
        "groq_json",
        lambda *_a, **_kw: {
            "next_question": None,
            "slot": None,
            "filled": {"where": "knee", "since": "today", "fever": None, "fall": None, "can_use": None, "worse": None},
            "needs_photo": False,
            "done": True,
            "result": {
                "severity": "SEE_DOCTOR",
                "first_aid": "Rest your leg.",
                "doctor_type": "bone doctor",
                "when": "today",
                "confidence": 0.4,
                "doctor_summary": ["Knee pain"],
                "suggestion": "Examine knee",
            },
        },
    )
    r = client.post("/v1/turn", json=_base_turn(input="my knee hurts"), headers=H)
    assert r.status_code == 200
    assert r.json()["severity"] == "EMERGENCY"
    assert r.json()["risk"] == "CRITICAL"


def test_symptom_needs_photo_opens_camera(monkeypatch):
    monkeypatch.setattr(orch_mod, "route", lambda _x: "symptom")
    monkeypatch.setattr(
        symptom_mod,
        "groq_json",
        lambda *_a, **_kw: {
            "next_question": "Can you walk?",
            "slot": "can_use",
            "filled": {"where": "knee", "since": None, "fever": None, "fall": None, "can_use": None, "worse": None},
            "needs_photo": True,
            "done": False,
            "result": None,
        },
    )
    r = client.post("/v1/turn", json=_base_turn(input="my knee is swollen"), headers=H)
    assert r.status_code == 200
    assert r.json()["camera"] == "SYMPTOM"


def test_symptom_first_aid_strips_medicine_names(monkeypatch):
    monkeypatch.setattr(orch_mod, "route", lambda _x: "symptom")
    monkeypatch.setattr(
        symptom_mod,
        "groq_json",
        lambda *_a, **_kw: {
            "next_question": None,
            "slot": None,
            "filled": {"where": "head", "since": "today", "fever": None, "fall": None, "can_use": None, "worse": None},
            "needs_photo": False,
            "done": True,
            "result": {
                "severity": "NOT_SERIOUS",
                "first_aid": "Take paracetamol and rest.",
                "doctor_type": None,
                "when": "if not better in two days",
                "confidence": 0.9,
                "doctor_summary": [],
                "suggestion": None,
            },
        },
    )
    r = client.post("/v1/turn", json=_base_turn(input="mild headache"), headers=H)
    assert r.status_code == 200
    assert "paracetamol" not in r.json()["reply"].lower()


def test_what_is_this_tablet_opens_strip_camera(monkeypatch):
    monkeypatch.setattr(orch_mod, "route", lambda _x: "medicine")
    r = client.post("/v1/turn", json=_base_turn(input="what is this tablet"), headers=H)
    assert r.status_code == 200
    assert r.json()["camera"] == "STRIP"
