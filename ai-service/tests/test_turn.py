import os

os.environ["INTERNAL_SECRET"] = "test-secret"
os.environ["GROQ_API_KEY"] = "gsk_test"

from fastapi.testclient import TestClient  # noqa: E402

import app.brain as brain_mod  # noqa: E402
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


def _brain_out(**overrides):
    return {
        "reply": "Drink plenty of water and rest.",
        "actions": [],
        "severity": "NOT_SERIOUS",
        "confidence": 0.9,
        "case_notes": ["mild fever"],
        **overrides,
    }


def test_plain_advice_keeps_reply_and_case_notes(monkeypatch):
    monkeypatch.setattr(brain_mod, "groq_json", lambda *_a, **_kw: _brain_out())
    r = client.post("/v1/turn", json=_base_turn(input="mild fever"), headers=H)
    assert r.status_code == 200
    body = r.json()
    assert body["reply"] == "Drink plenty of water and rest."
    assert body["agent"] == "brain"
    assert body["state"]["case_notes"] == ["mild fever"]


def test_history_is_sent_in_order(monkeypatch):
    seen = {}

    def fake_groq(model, system, msgs, **_kw):
        seen["msgs"] = msgs
        return _brain_out()

    monkeypatch.setattr(brain_mod, "groq_json", fake_groq)
    hist = [
        {"role": "user", "text": "t1"},
        {"role": "assistant", "text": "r1"},
        {"role": "user", "text": "t2"},
    ]
    r = client.post("/v1/turn", json=_base_turn(input="t3", history=hist), headers=H)
    assert r.status_code == 200
    assert [m["content"] for m in seen["msgs"]] == ["t1", "r1", "t2", "t3"]


def test_open_camera_strip(monkeypatch):
    act = {"type": "open_camera", "camera_kind": "STRIP", "risk": None, "summary": [], "suggestion": None}
    monkeypatch.setattr(brain_mod, "groq_json", lambda *_a, **_kw: _brain_out(reply="Show me the strip.", actions=[act]))
    r = client.post("/v1/turn", json=_base_turn(input="what is this tablet"), headers=H)
    assert r.status_code == 200
    assert r.json()["camera"] == "STRIP"


def test_propose_booking_with_and_without_doctor(monkeypatch):
    act = {"type": "propose_booking", "camera_kind": None, "risk": None, "summary": [], "suggestion": None}
    monkeypatch.setattr(
        brain_mod,
        "groq_json",
        lambda *_a, **_kw: _brain_out(reply="Rest your knee.", severity="SEE_DOCTOR", actions=[act]),
    )
    r_yes = client.post("/v1/turn", json=_base_turn(input="knee hurts", patient_context="Family doctor: Dr. Rao"), headers=H)
    assert r_yes.status_code == 200
    assert r_yes.json()["confirm"]["action"] == "book"
    assert r_yes.json()["reply"].endswith("Shall I book Dr. Rao?")

    r_no = client.post("/v1/turn", json=_base_turn(input="knee hurts", patient_context=""), headers=H)
    assert r_no.status_code == 200
    assert r_no.json()["confirm"] is None
    assert "Shall I book" not in r_no.json()["reply"]


def test_drug_name_triggers_retry_and_strips_if_still_dirty(monkeypatch):
    calls = {"n": 0}

    def fake_clean(*_a, **_kw):
        calls["n"] += 1
        if calls["n"] == 1:
            return _brain_out(reply="Take paracetamol and rest.")
        return _brain_out(reply="Drink water and rest.")

    monkeypatch.setattr(brain_mod, "groq_json", fake_clean)
    r1 = client.post("/v1/turn", json=_base_turn(input="fever"), headers=H)
    assert r1.status_code == 200
    assert calls["n"] == 2
    assert r1.json()["reply"] == "Drink water and rest."

    calls["n"] = 0
    monkeypatch.setattr(brain_mod, "groq_json", lambda *_a, **_kw: (calls.__setitem__("n", calls["n"] + 1) or _brain_out(reply="Take paracetamol now. Drink plenty of water.")))
    r2 = client.post("/v1/turn", json=_base_turn(input="fever"), headers=H)
    assert r2.status_code == 200
    assert calls["n"] == 2
    assert "paracetamol" not in r2.json()["reply"].lower()
    assert "Drink plenty of water." in r2.json()["reply"]


def test_patients_own_medicine_name_is_allowed(monkeypatch):
    calls = {"n": 0}

    def fake_groq(*_a, **_kw):
        calls["n"] += 1
        return _brain_out(reply="Your Amlodipine is due now.")

    monkeypatch.setattr(brain_mod, "groq_json", fake_groq)
    r = client.post("/v1/turn", json=_base_turn(input="which tablet now"), headers=H)
    assert r.status_code == 200
    assert calls["n"] == 1
    assert "Amlodipine" in r.json()["reply"]


def test_simple_mode_digit_calls_simplify(monkeypatch):
    called = {"ok": False}
    monkeypatch.setattr(brain_mod, "groq_json", lambda *_a, **_kw: _brain_out(reply="Drink 2 glasses of water."))

    def fake_simplify(rep, lang):
        called["ok"] = True
        return "Drink water."

    monkeypatch.setattr(brain_mod, "simplify", fake_simplify)
    r = client.post("/v1/turn", json=_base_turn(input="fever"), headers=H)
    assert r.status_code == 200
    assert called["ok"] is True
    assert r.json()["reply"] == "Drink water."


def test_low_confidence_see_doctor_escalates_to_emergency(monkeypatch):
    monkeypatch.setattr(brain_mod, "groq_json", lambda *_a, **_kw: _brain_out(severity="SEE_DOCTOR", confidence=0.4))
    r = client.post("/v1/turn", json=_base_turn(input="dizzy"), headers=H)
    assert r.status_code == 200
    body = r.json()
    assert body["severity"] == "EMERGENCY"
    assert body["risk"] == "CRITICAL"
    assert len(body["doctor_summary"]) >= 1


def test_end_conversation_action(monkeypatch):
    act = {"type": "end_conversation", "camera_kind": None, "risk": None, "summary": [], "suggestion": None}
    monkeypatch.setattr(brain_mod, "groq_json", lambda *_a, **_kw: _brain_out(reply="Take care.", actions=[act], severity=None))
    r = client.post("/v1/turn", json=_base_turn(input="I will rest now"), headers=H)
    assert r.status_code == 200
    assert r.json()["end_conversation"] is True


def test_strip_unsure_never_says_yes_and_skips_brain(monkeypatch):
    monkeypatch.setattr(brain_mod, "groq_json", lambda *_a, **_kw: (_ for _ in ()).throw(AssertionError("brain should not run")))
    r = client.post(
        "/v1/turn",
        json=_base_turn(input="", camera_result={"kind": "STRIP", "status": "unsure"}),
        headers=H,
    )
    assert r.status_code == 200
    low = r.json()["reply"].lower()
    assert "this is your" not in low
    assert "yes" not in low


def test_main_model_error_retries_fast_model(monkeypatch):
    seen_models = []

    def fake_groq(model, system, msgs, **_kw):
        seen_models.append(model)
        if len(seen_models) == 1:
            raise GroqError("overloaded")
        return _brain_out(reply="Rest well.")

    monkeypatch.setattr(brain_mod, "groq_json", fake_groq)
    r = client.post("/v1/turn", json=_base_turn(input="headache"), headers=H)
    assert r.status_code == 200
    assert len(seen_models) == 2
    assert seen_models[0] == settings().groq_chat_model
    assert seen_models[1] == settings().groq_fast_model
    assert r.json()["reply"] == "Rest well."


def test_symptom_camera_result_sends_photo_message_to_brain(monkeypatch):
    seen = {}

    def fake_groq(model, system, msgs, **_kw):
        seen["msgs"] = msgs
        return _brain_out(reply="Thank you, your doctor will check it.")

    monkeypatch.setattr(brain_mod, "groq_json", fake_groq)
    r = client.post(
        "/v1/turn",
        json=_base_turn(input="", camera_result={"kind": "SYMPTOM", "status": "saved", "report_title": "Photo"}),
        headers=H,
    )
    assert r.status_code == 200
    assert "shown the problem to the camera" in seen["msgs"][-1]["content"]
