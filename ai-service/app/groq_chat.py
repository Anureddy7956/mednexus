"""Chat replies through Groq (OpenAI-compatible API), with a strict JSON schema so the reply
has exactly the ChatResult shape."""

from .config import settings
from .groq_client import groq_json
from .llm import ChatResult
from .prompts import CHAT_SYSTEM, LANG_NAMES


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
    messages = [{"role": "user" if m["role"] == "user" else "assistant", "content": m["text"]} for m in history]
    messages.append({"role": "user", "content": user_input})
    out = groq_json(s.groq_chat_model, system, messages, CHAT_SCHEMA, timeout=15, max_tokens=1024)
    return ChatResult.model_validate(out)
