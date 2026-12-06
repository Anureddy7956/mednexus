import os

os.environ["INTERNAL_SECRET"] = "test-secret"
os.environ["GEMINI_API_KEY"] = ""

from fastapi.testclient import TestClient  # noqa: E402

from app.config import settings  # noqa: E402
from app.llm import ChatResult, OcrResult, set_llm  # noqa: E402
from app.main import app  # noqa: E402

settings.cache_clear()
client = TestClient(app)
H = {"X-Internal-Secret": "test-secret"}


class FakeLLM:
    def chat(self, lang, context, history, user_input):
        return ChatResult(reply="Go to hospital", severity="EMERGENCY", actions=[], doctor_summary=["x"], risk="CRITICAL")

    def ocr(self, image, mime, kind):
        return OcrResult(text="LDL Cholesterol : 162 mg/dL", title="Lipid profile")

    def transcribe(self, audio, mime, lang):
        return "my knee hurts"


def teardown_function():
    set_llm(None)


def test_rejects_missing_secret():
    assert client.post("/v1/chat", json={"input": "hi"}).status_code == 401


def test_503_when_gemini_not_configured():
    set_llm(None)
    r = client.post("/v1/chat", json={"input": "hi"}, headers=H)
    assert r.status_code == 503


def test_emergency_always_offers_sos():
    set_llm(FakeLLM())
    r = client.post("/v1/chat", json={"input": "dizzy", "lang": "kn"}, headers=H)
    assert r.status_code == 200
    assert r.json()["actions"][0]["action"] == "sos"


def test_ocr_returns_text():
    set_llm(FakeLLM())
    r = client.post("/v1/ocr", files={"file": ("a.jpg", b"\xff\xd8fake", "image/jpeg")}, data={"kind": "REPORT"}, headers=H)
    assert r.status_code == 200
    assert r.json()["text"].startswith("LDL")
    assert r.json()["engine"] == "gemini"


def test_rejects_oversized_upload():
    set_llm(FakeLLM())
    big = b"0" * (10 * 1024 * 1024 + 10)
    r = client.post("/v1/ocr", files={"file": ("a.jpg", big, "image/jpeg")}, headers=H)
    assert r.status_code == 413


def test_stt_sends_gemini_supported_mime():
    seen = {}

    class Rec(FakeLLM):
        def transcribe(self, audio, mime, lang):
            seen["mime"] = mime
            return "my knee hurts"

    set_llm(Rec())
    r = client.post("/v1/stt", files={"file": ("voice.m4a", b"fake", "audio/m4a")}, data={"lang": "en"}, headers=H)
    assert r.status_code == 200
    assert r.json()["text"] == "my knee hurts"
    assert seen["mime"] == "audio/mp4"


class _Resp:
    def __init__(self, status, body):
        self.status_code, self._body, self.text = status, body, str(body)

    def json(self):
        return self._body


def _with_groq(monkeypatch, resp):
    import app.groq_stt as g

    sent = {}

    def fake_post(url, headers, data, files, timeout):
        sent.update(url=url, data=data, name=files["file"][0])
        return resp

    monkeypatch.setenv("GROQ_API_KEY", "gsk_test")
    settings.cache_clear()
    monkeypatch.setattr(g.httpx, "post", fake_post)
    return sent


def test_stt_uses_groq_when_configured(monkeypatch):
    sent = _with_groq(monkeypatch, _Resp(200, {"text": " nanna mandi novu "}))
    try:
        r = client.post("/v1/stt", files={"file": ("voice.m4a", b"fake", "audio/m4a")}, data={"lang": "kn"}, headers=H)
    finally:
        monkeypatch.delenv("GROQ_API_KEY")
        settings.cache_clear()
    assert r.status_code == 200
    assert r.json() == {"text": "nanna mandi novu", "engine": "groq"}
    assert sent["data"]["language"] == "kn"
    assert sent["data"]["model"] == "whisper-large-v3"
    assert sent["name"] == "voice.m4a"


def test_stt_falls_back_to_gemini_when_groq_fails(monkeypatch):
    _with_groq(monkeypatch, _Resp(429, {"error": "rate limited"}))
    set_llm(FakeLLM())
    try:
        r = client.post("/v1/stt", files={"file": ("voice.m4a", b"fake", "audio/m4a")}, headers=H)
    finally:
        monkeypatch.delenv("GROQ_API_KEY")
        settings.cache_clear()
    assert r.status_code == 200
    assert r.json()["engine"] == "gemini"


def _with_groq_chat(monkeypatch, resp):
    import json as _json

    import app.groq_chat as gc

    sent = {}

    def fake_post(url, headers, json, timeout):
        sent.update(url=url, body=json)
        return resp

    monkeypatch.setenv("GROQ_API_KEY", "gsk_test")
    settings.cache_clear()
    monkeypatch.setattr(gc.httpx, "post", fake_post)
    return sent, _json


def test_chat_uses_groq_and_keeps_sos_safety_net(monkeypatch):
    import json as _json

    reply = {"reply": "Please press SOS now.", "severity": "EMERGENCY", "actions": [], "doctor_summary": ["chest pain"],
             "suggestion": None, "risk": "CRITICAL"}
    sent, _ = _with_groq_chat(monkeypatch, _Resp(200, {"choices": [{"message": {"content": _json.dumps(reply)}}]}))
    try:
        r = client.post("/v1/chat", json={"input": "chest pain", "lang": "hi"}, headers=H)
    finally:
        monkeypatch.delenv("GROQ_API_KEY")
        settings.cache_clear()
    assert r.status_code == 200
    assert r.json()["reply"] == "Please press SOS now."
    assert r.json()["actions"][0]["action"] == "sos"
    body = sent["body"]
    assert body["model"] == "openai/gpt-oss-120b"
    assert body["response_format"]["json_schema"]["strict"] is True
    assert "Hindi" in body["messages"][0]["content"]
    assert body["messages"][-1] == {"role": "user", "content": "chest pain"}


def test_chat_falls_back_to_gemini_when_groq_fails(monkeypatch):
    _with_groq_chat(monkeypatch, _Resp(429, {"error": "rate limited"}))
    set_llm(FakeLLM())
    try:
        r = client.post("/v1/chat", json={"input": "dizzy"}, headers=H)
    finally:
        monkeypatch.delenv("GROQ_API_KEY")
        settings.cache_clear()
    assert r.status_code == 200
    assert r.json()["reply"] == "Go to hospital"
