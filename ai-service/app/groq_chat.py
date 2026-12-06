"""Chat replies through Groq (OpenAI-compatible API), with a strict JSON schema so the reply
has exactly the ChatResult shape. Used before Gemini, whose free tier allows only 20 requests a day."""

import logging

import httpx

from .config import settings
from .groq_stt import GroqError
from .llm import ChatResult
from .prompts import CHAT_SYSTEM, LANG_NAMES

log = logging.getLogger(__name__)

GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions"


def _nullable_enum(*values: str) -> dict:
    return {"anyOf": [{"type": "string", "enum": list(values)}, {"type": "null"}]}


# Strict mode: every property listed in "required", no extra properties, optional fields nullable.
CHAT_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["reply", "severity", "actions", "doctor_summary", "suggestion", "risk"],
    "properties": {
        "reply": {"type": "string"},
        "severity": _nullable_enum("NOT_SERIOUS", "SEE_DOCTOR", "EMERGENCY"),
        "actions": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["label", "action"],
                "properties": {"label": {"type": "string"}, "action": {"type": "string", "enum": ["book", "remind", "sos"]}},
            },
        },
        "doctor_summary": {"type": "array", "items": {"type": "string"}},
        "suggestion": {"anyOf": [{"type": "string"}, {"type": "null"}]},
        "risk": _nullable_enum("CRITICAL", "MODERATE", "LOW"),
    },
}


def groq_chat(lang: str, context: str, history: list[dict], user_input: str) -> ChatResult:
    s = settings()
    system = CHAT_SYSTEM.format(lang=LANG_NAMES.get(lang, "English"), context=context or "Not provided")
    messages = [{"role": "system", "content": system}]
    messages += [{"role": "user" if m["role"] == "user" else "assistant", "content": m["text"]} for m in history]
    messages.append({"role": "user", "content": user_input})
    body = {
        "model": s.groq_chat_model,
        "messages": messages,
        "temperature": 0.2,
        "max_completion_tokens": 1024,
        "response_format": {"type": "json_schema", "json_schema": {"name": "chat_result", "strict": True, "schema": CHAT_SCHEMA}},
    }
    if s.groq_chat_model.startswith("openai/gpt-oss") and s.groq_reasoning_effort:
        body["reasoning_effort"] = s.groq_reasoning_effort
    try:
        # Short timeout: Gemini still has time to answer within the backend's 50 s limit if Groq fails.
        r = httpx.post(GROQ_CHAT_URL, headers={"Authorization": f"Bearer {s.groq_api_key}"}, json=body, timeout=15)
    except httpx.HTTPError as e:
        raise GroqError(f"Groq unreachable: {e}") from e
    if r.status_code != 200:
        raise GroqError(f"Groq {r.status_code}: {r.text[:300]}")
    try:
        content = r.json()["choices"][0]["message"]["content"]
        return ChatResult.model_validate_json(content)
    except Exception as e:
        raise GroqError(f"Groq returned an unexpected reply: {e}") from e
