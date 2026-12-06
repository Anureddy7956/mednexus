"""General conversation agent."""

from ..config import settings
from ..groq_client import groq_json
from ..prompts import LANG_NAMES, SIMPLE_STYLE
from .common import REPLY_SCHEMA, TurnIn, TurnOut


def run_general(t: TurnIn) -> TurnOut:
    lang_name = LANG_NAMES.get(t.lang, "English")
    style = SIMPLE_STYLE.format(lang=lang_name) if t.mode == "simple" else f"Reply in {lang_name} in short plain sentences."
    system = f"{style}\nPatient context: {t.patient_context or 'None'}\nReturn {{\"reply\": str}}."
    messages = [{"role": m.role, "content": m.text} for m in t.history]
    messages.append({"role": "user", "content": t.input or "Hello"})
    out = groq_json(settings().groq_chat_model, system, messages, schema=REPLY_SCHEMA, timeout=15)
    return TurnOut(reply=str(out.get("reply") or ""), agent=None, state={})
