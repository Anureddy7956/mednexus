"""Intent router using the fast Groq model."""

import logging
from typing import Literal

from ..config import settings
from ..groq_client import groq_json

log = logging.getLogger(__name__)

Intent = Literal["symptom", "medicine", "report", "booking", "general"]

ROUTER_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["intent"],
    "properties": {"intent": {"type": "string", "enum": ["symptom", "medicine", "report", "booking", "general"]}},
}

ROUTER_SYSTEM = """Classify the user's message into one intent. The user may speak Kannada, Hindi, Telugu, Tamil, or English, in native or Latin script.
- symptom: feeling unwell, pain, swelling, rash, fever, dizziness (e.g. "my knee is swollen", "ನನಗೆ ತಲೆ ಸುತ್ತುತ್ತಿದೆ")
- medicine: which tablet, what is this tablet, did I take, tablet times, many tablets (e.g. "what is this tablet", "did I take my BP pill")
- report: my report, test results, show my report (e.g. "read my blood report", "what did my last report say")
- booking: see or book a doctor, appointment (e.g. "book Dr. Rao", "I want to see the doctor")
- general: greetings, questions about the app, anything else (e.g. "hello", "how does this app work")
Return JSON: {"intent": "..."}."""


def route(user_input: str) -> Intent:
    try:
        out = groq_json(
            settings().groq_fast_model,
            ROUTER_SYSTEM,
            [{"role": "user", "content": user_input}],
            schema=ROUTER_SCHEMA,
            timeout=6,
            max_tokens=40,
        )
        intent = out.get("intent")
        if intent in ("symptom", "medicine", "report", "booking", "general"):
            return intent
    except Exception as e:
        log.warning("router failed, defaulting to general: %s", e)
    return "general"
