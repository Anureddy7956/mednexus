import json as _json
import os

os.environ["INTERNAL_SECRET"] = "test-secret"
os.environ["GROQ_API_KEY"] = ""

from fastapi.testclient import TestClient  # noqa: E402

from app.config import settings  # noqa: E402
from app.main import app  # noqa: E402

settings.cache_clear()
client = TestClient(app)
H = {"X-Internal-Secret": "test-secret"}


class _Resp:
    def __init__(self, status, body):
        self.status_code, self._body, self.text = status, body, str(body)

    def json(self):
        return self._body


def test_rejects_missing_secret():
    assert client.post("/v1/chat", json={"input": "hi"}).status_code == 401


def test_503_when_groq_not_configured(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "")
    settings.cache_clear()
    r = client.post("/v1/chat", json={"input": "hi"}, headers=H)
    assert r.status_code == 503


def test_rejects_oversized_upload():
    big = b"0" * (10 * 1024 * 1024 + 10)
    r = client.post("/v1/ocr", files={"file": ("a.jpg", big, "image/jpeg")}, headers=H)
    assert r.status_code == 413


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
    assert "Health conversation" in sent["data"]["prompt"]
    assert sent["name"] == "voice.m4a"


def _with_groq_json(monkeypatch, resp, extra_env=None):
    import app.groq_client as gc

    sent = {}

    def fake_post(url, headers, json, timeout):
        sent.update(url=url, body=json)
        return resp

    monkeypatch.setenv("GROQ_API_KEY", "gsk_test")
    for k, v in (extra_env or {}).items():
        monkeypatch.setenv(k, v)
    settings.cache_clear()
    monkeypatch.setattr(gc.httpx, "post", fake_post)
    return sent


def test_chat_uses_groq_and_keeps_sos_safety_net(monkeypatch):
    reply = {
        "reply": "Please press SOS now.",
        "severity": "EMERGENCY",
        "actions": [],
        "doctor_summary": ["chest pain"],
        "suggestion": None,
        "risk": "CRITICAL",
    }
    sent = _with_groq_json(monkeypatch, _Resp(200, {"choices": [{"message": {"content": _json.dumps(reply)}}]}))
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


def test_chat_502_when_groq_fails(monkeypatch):
    _with_groq_json(monkeypatch, _Resp(429, {"error": "rate limited"}))
    try:
        r = client.post("/v1/chat", json={"input": "dizzy"}, headers=H)
    finally:
        monkeypatch.delenv("GROQ_API_KEY")
        settings.cache_clear()
    assert r.status_code == 502


def test_ocr_uses_groq_vision(monkeypatch):
    payload = _json.dumps({"text": "LDL 162", "title": "Lipid", "strip_name": None})
    sent = _with_groq_json(
        monkeypatch,
        _Resp(200, {"choices": [{"message": {"content": payload}}]}),
        extra_env={"GROQ_VISION_MODEL": "x"},
    )
    try:
        r = client.post("/v1/ocr", files={"file": ("a.jpg", b"\xff\xd8fake", "image/jpeg")}, data={"kind": "REPORT"}, headers=H)
    finally:
        monkeypatch.delenv("GROQ_API_KEY")
        monkeypatch.delenv("GROQ_VISION_MODEL")
        settings.cache_clear()
    assert r.status_code == 200
    assert r.json()["engine"] == "groq"
    assert r.json()["text"] == "LDL 162"
    user_parts = sent["body"]["messages"][-1]["content"]
    assert any(isinstance(p, dict) and p.get("type") == "image_url" for p in user_parts)


def test_ocr_falls_back_to_local(monkeypatch):
    import app.main as m

    _with_groq_json(monkeypatch, _Resp(500, {"error": "down"}), extra_env={"GROQ_VISION_MODEL": "x"})
    monkeypatch.setattr(m, "local_ocr", lambda _img: "Amlodipine 5 mg")
    try:
        r = client.post("/v1/ocr", files={"file": ("a.jpg", b"\xff\xd8fake", "image/jpeg")}, data={"kind": "STRIP"}, headers=H)
    finally:
        monkeypatch.delenv("GROQ_API_KEY")
        monkeypatch.delenv("GROQ_VISION_MODEL")
        settings.cache_clear()
    assert r.status_code == 200
    assert r.json()["engine"] == "local"
    assert r.json()["strip_name"] == "Amlodipine 5 mg"
