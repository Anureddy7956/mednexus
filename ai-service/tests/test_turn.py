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


def test_translate_simple_passes_language_and_returns_translation(monkeypatch):
    import app.agents.common as common_mod

    seen = {}

    def fake_groq(model, system, msgs, **_kw):
        seen["system"] = system
        return {"reply": "ಸರಿ"}

    monkeypatch.setattr(common_mod, "groq_json", fake_groq)
    assert common_mod.translate_simple("OK", "kn") == "ಸರಿ"
    assert "Kannada" in seen["system"]


def test_booking_strips_trailing_question_and_respects_severity(monkeypatch):
    act = {"type": "propose_booking", "camera_kind": None, "risk": None, "summary": [], "suggestion": None}
    # Rule 1: SEE_DOCTOR with no propose_booking action and trailing "?" -> strips question, adds booking tail
    monkeypatch.setattr(
        brain_mod,
        "groq_json",
        lambda *_a, **_kw: _brain_out(reply="Rest your leg. Did you fall?", severity="SEE_DOCTOR", actions=[]),
    )
    r1 = client.post("/v1/turn", json=_base_turn(input="knee hurts"), headers=H)
    assert r1.status_code == 200
    assert r1.json()["confirm"]["action"] == "book"
    assert r1.json()["reply"] == "Rest your leg. Shall I book Dr. Rao?"
    assert r1.json()["reply"].count("?") == 1

    # Already offered at SEE_DOCTOR, next turn SEE_DOCTOR -> no second offer
    monkeypatch.setattr(
        brain_mod,
        "groq_json",
        lambda *_a, **_kw: _brain_out(reply="Drink water.", severity="SEE_DOCTOR", actions=[act]),
    )
    r2 = client.post(
        "/v1/turn",
        json=_base_turn(input="also headache", state={"case_notes": [], "booking_offered": True, "booking_offered_severity": "SEE_DOCTOR"}),
        headers=H,
    )
    assert r2.status_code == 200
    assert r2.json()["confirm"] is None
    assert "Shall I book" not in r2.json()["reply"]

    # Offered at NOT_SERIOUS, next turn SEE_DOCTOR -> offered again
    r3 = client.post(
        "/v1/turn",
        json=_base_turn(input="now it is worse", state={"case_notes": [], "booking_offered": True, "booking_offered_severity": "NOT_SERIOUS"}),
        headers=H,
    )
    assert r3.status_code == 200
    assert r3.json()["confirm"]["action"] == "book"
    assert r3.json()["reply"].endswith("Shall I book Dr. Rao?")


def test_no_family_doctor_appends_see_a_doctor(monkeypatch):
    monkeypatch.setattr(
        brain_mod,
        "groq_json",
        lambda *_a, **_kw: _brain_out(reply="Sip warm water and rest.", severity="SEE_DOCTOR", actions=[]),
    )
    r = client.post("/v1/turn", json=_base_turn(input="bad stomach pain", patient_context=""), headers=H)
    assert r.status_code == 200
    assert r.json()["confirm"] is None
    assert "Please see a doctor soon." in r.json()["reply"]


def test_greeting_clears_severity_when_no_case_notes_and_no_actions(monkeypatch):
    monkeypatch.setattr(
        brain_mod,
        "groq_json",
        lambda *_a, **_kw: _brain_out(reply="Hello! How can I help?", severity="NOT_SERIOUS", actions=[], case_notes=[]),
    )
    r = client.post("/v1/turn", json=_base_turn(input="Hello, how are you?"), headers=H)
    assert r.status_code == 200
    assert r.json()["severity"] is None


def test_split_sentences_keeps_dr_abbreviation():
    from app.agents.common import split_sentences

    sents = split_sentences("Talk to Dr. Rao today. Rest well.")
    assert sents == ["Talk to Dr. Rao today.", "Rest well."]


def test_user_named_drug_kept_without_retry(monkeypatch):
    calls = 0

    def fake_groq(*_a, **_kw):
        nonlocal calls
        calls += 1
        return _brain_out(reply="Please do not take the amoxicillin, ask Dr. Rao.", severity="SEE_DOCTOR")

    monkeypatch.setattr(brain_mod, "groq_json", fake_groq)
    r = client.post("/v1/turn", json=_base_turn(input="My neighbour gave me amoxicillin"), headers=H)
    assert r.status_code == 200
    assert calls == 1
    assert "Please do not take the amoxicillin, ask Dr. Rao." in r.json()["reply"]


def test_unmentioned_drug_still_removed(monkeypatch):
    monkeypatch.setattr(
        brain_mod,
        "groq_json",
        lambda *_a, **_kw: _brain_out(reply="Take paracetamol now. Rest well."),
    )
    r = client.post("/v1/turn", json=_base_turn(input="I have a fever"), headers=H)
    assert r.status_code == 200
    assert "paracetamol" not in r.json()["reply"].lower()
    assert "Rest well." in r.json()["reply"]


def test_unprescribed_drug_prepends_warning_and_sets_see_doctor(monkeypatch):
    monkeypatch.setattr(
        brain_mod,
        "groq_json",
        lambda *_a, **_kw: _brain_out(reply="Please check with Dr. Rao first.", severity="NOT_SERIOUS"),
    )
    r = client.post("/v1/turn", json=_base_turn(input="My neighbour gave me amoxicillin, can I take it?"), headers=H)
    assert r.status_code == 200
    assert r.json()["reply"].startswith("Please do not take amoxicillin")
    assert r.json()["severity"] == "SEE_DOCTOR"


def test_unprescribed_drug_no_duplicate_warning_when_already_warned(monkeypatch):
    monkeypatch.setattr(
        brain_mod,
        "groq_json",
        lambda *_a, **_kw: _brain_out(reply="Please do not take the amoxicillin, ask Dr. Rao.", severity="SEE_DOCTOR"),
    )
    r = client.post("/v1/turn", json=_base_turn(input="My neighbour gave me amoxicillin, can I take it?"), headers=H)
    assert r.status_code == 200
    assert r.json()["reply"].count("do not take") == 1


def test_own_prescribed_medicine_does_not_trigger_warning(monkeypatch):
    monkeypatch.setattr(
        brain_mod,
        "groq_json",
        lambda *_a, **_kw: _brain_out(reply="Yes, you took your BP tablet this morning.", severity="NOT_SERIOUS"),
    )
    body = _base_turn(
        input="Did I take amlodipine?",
        medicines=[{"id": "1", "name": "Amlodipine", "purpose": "BP", "dose": "5 mg", "times": ["morning"]}],
    )
    r = client.post("/v1/turn", json=body, headers=H)
    assert r.status_code == 200
    assert "do not take" not in r.json()["reply"].lower()
    assert r.json()["severity"] == "NOT_SERIOUS"


def test_groq_json_retries_on_tool_use_failed(monkeypatch):
    import app.groq_client as gc

    class FakeResp:
        def __init__(self, status_code, data):
            self.status_code = status_code
            self._data = data
            self.text = str(data)

        def json(self):
            return self._data

    seen_formats = []

    def fake_post(_url, headers=None, json=None, timeout=None):
        seen_formats.append(json["response_format"]["type"])
        if len(seen_formats) == 1:
            return FakeResp(400, {"error": {"code": "tool_use_failed"}})
        return FakeResp(200, {"choices": [{"message": {"content": '{"reply":"ok"}'}}]})

    monkeypatch.setattr(gc.httpx, "post", fake_post)
    monkeypatch.setattr(gc, "_key", lambda: "k")
    out = gc.groq_json("openai/gpt-oss-20b", "sys", [{"role": "user", "content": "hi"}], schema={"type": "object"})
    assert out == {"reply": "ok"}
    assert seen_formats == ["json_schema", "json_object"]


def test_many_tablets_question_opens_strip_camera(monkeypatch):
    monkeypatch.setattr(
        brain_mod,
        "groq_json",
        lambda *_a, **_kw: _brain_out(reply="You have BP and sugar tablets.", actions=[]),
    )
    r = client.post(
        "/v1/turn",
        json=_base_turn(input="I don't know, there are many tablets. Can you help me in finding which tablet is for what?"),
        headers=H,
    )
    assert r.status_code == 200
    assert r.json()["camera"] == "STRIP"
    assert "camera" in r.json()["reply"].lower()
    assert "strip" in r.json()["reply"].lower()


def test_strip_other_names_tablet_and_explains_use(monkeypatch):
    import app.agents.medicine as med_mod

    monkeypatch.setattr(med_mod, "groq_json", lambda *_a, **_kw: {"use": "pain and fever"})
    r = client.post(
        "/v1/turn",
        json=_base_turn(input="", camera_result={"kind": "STRIP", "status": "other", "read_name": "Dolo 650"}),
        headers=H,
    )
    assert r.status_code == 200
    assert "Dolo 650" in r.json()["reply"]
    assert "pain and fever" in r.json()["reply"]


def test_tablet_question_overrides_symptom_camera_to_strip(monkeypatch):
    act = {"type": "open_camera", "camera_kind": "SYMPTOM", "risk": None, "summary": [], "suggestion": None}
    monkeypatch.setattr(
        brain_mod,
        "groq_json",
        lambda *_a, **_kw: _brain_out(reply="Show me.", actions=[act]),
    )
    r = client.post("/v1/turn", json=_base_turn(input="which strip is it"), headers=H)
    assert r.status_code == 200
    assert r.json()["camera"] == "STRIP"
