"""Shared models and helpers for the voice agents."""

import logging
import re
from typing import Literal, Optional

from pydantic import BaseModel, Field

from ..config import settings
from ..groq_client import groq_json
from ..prompts import LANG_NAMES, SIMPLE_STYLE
from ..simple_check import needs_rewrite

log = logging.getLogger(__name__)


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(max_length=4000)


class Med(BaseModel):
    id: str
    name: str
    purpose: Optional[str] = None
    dose: str
    times: list[str]


class DoseNow(BaseModel):
    medicine_id: str
    name: str
    purpose: Optional[str] = None
    part: str
    state: str  # TAKEN|MISSED|DUE|UPCOMING


class CameraResult(BaseModel):
    kind: Literal["STRIP", "REPORT", "SYMPTOM"]
    status: Literal["match", "other", "unsure", "saved"]
    medicine_id: Optional[str] = None
    read_name: Optional[str] = None
    report_title: Optional[str] = None


class TurnIn(BaseModel):
    lang: str = "en"
    mode: Literal["simple", "smart"] = "simple"
    input: str = ""
    history: list[Turn] = Field(default_factory=list, max_length=16)
    patient_context: str = ""
    medicines: list[Med] = Field(default_factory=list)
    today: list[DoseNow] = Field(default_factory=list)
    agent: Optional[str] = None
    state: dict = Field(default_factory=dict)
    camera_result: Optional[CameraResult] = None


class TurnOut(BaseModel):
    reply: str
    tail: Optional[str] = None
    agent: Optional[str] = None
    state: dict = Field(default_factory=dict)
    severity: Optional[Literal["NOT_SERIOUS", "SEE_DOCTOR", "EMERGENCY"]] = None
    confidence: float = 1.0
    camera: Optional[Literal["STRIP", "REPORT", "SYMPTOM"]] = None
    confirm: Optional[dict] = None
    end_conversation: bool = False
    doctor_summary: list[str] = Field(default_factory=list)
    suggestion: Optional[str] = None
    risk: Optional[Literal["CRITICAL", "MODERATE", "LOW"]] = None


REPLY_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["reply"],
    "properties": {"reply": {"type": "string"}},
}


_ABBR = r"(?<!\bDr\.)(?<!\bMr\.)(?<!\bMrs\.)(?<!\bMs\.)(?<!\bSt\.)"   # tested: keeps "Dr. Rao" together


def split_sentences(text: str) -> list[str]:
    return [p.strip() for p in re.split(rf"{_ABBR}(?<=[.!?।])\s+", text.strip()) if p.strip()]


def simplify(reply: str, lang: str) -> str:
    """Enforce short, plain, number-free speech. Never raises."""
    if not needs_rewrite(reply):
        return reply
    try:
        lang_name = LANG_NAMES.get(lang, "English")
        system = SIMPLE_STYLE.format(lang=lang_name) + '\nRewrite the text. Return {"reply": str}.'
        out = groq_json(settings().groq_fast_model, system, [{"role": "user", "content": reply}], schema=REPLY_SCHEMA, timeout=8)
        rewritten = str(out.get("reply") or "").strip()
        if rewritten and not needs_rewrite(rewritten):
            return rewritten
        if rewritten:
            reply = rewritten
    except Exception as e:
        log.warning("simplify rewrite failed: %s", e)
    parts = split_sentences(reply)
    return " ".join(parts[:4]) if parts else reply


def translate_simple(text: str, lang: str) -> str:
    """Translate a short fixed English template into `lang` using the fast model."""
    if lang == "en" or not lang:
        return text
    try:
        lang_name = LANG_NAMES.get(lang, "English")
        system = (
            f"Translate faithfully into {lang_name} using warm, simple everyday words. "
            "Keep every fact, medicine name, and meaning intact — do not drop or omit any sentence. "
            'Return {"reply": str}.'
        )
        out = groq_json(settings().groq_fast_model, system, [{"role": "user", "content": text}], schema=REPLY_SCHEMA, timeout=8)
        res = str(out.get("reply") or "").strip()
        return res or text
    except Exception as e:
        log.warning("translate_simple failed: %s", e)
        return text


def doctor_name(patient_context: str) -> Optional[str]:
    for line in patient_context.splitlines():
        if line.startswith("Family doctor:"):
            name = line.split(":", 1)[1].strip()
            return name or None
    return None
