"""Strip camera-result handler: deterministic matching, translated to user's language."""

import logging

from ..config import settings
from ..groq_client import groq_json
from .common import TurnIn, TurnOut, translate_simple

log = logging.getLogger(__name__)

USE_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["use"],
    "properties": {"use": {"type": "string"}},
}


def _med_label(name: str, purpose: str | None) -> str:
    return f"{purpose} tablet" if purpose else name


def _explain_other(read_name: str) -> str:
    try:
        out = groq_json(
            settings().groq_fast_model,
            'In very simple words, what is this medicine usually used for? Answer with a 3-6 word phrase like "pain and fever", or "unknown". Return {"use": str}.',
            [{"role": "user", "content": read_name}],
            schema=USE_SCHEMA,
            timeout=6,
            max_tokens=150,
        )
        return str(out.get("use") or "unknown").strip()
    except Exception:
        return "unknown"


def run_strip_result(t: TurnIn) -> TurnOut:
    state = dict(t.state or {})
    notes: list[str] = [str(n) for n in state.get("case_notes", [])]
    cr = t.camera_result
    if cr and cr.status == "match":
        med = next((m for m in t.medicines if m.id == cr.medicine_id), None)
        label = _med_label(med.name, med.purpose) if med else "medicine"
        doses = [d for d in t.today if d.medicine_id == cr.medicine_id]
        due = next((d for d in doses if d.state in ("DUE", "MISSED")), None)
        up = next((d for d in doses if d.state == "UPCOMING"), None)
        taken = next((d for d in doses if d.state == "TAKEN"), None)
        if due:
            msg = f"This is your {label}. Take it now."
        elif up:
            msg = f"This is your {label}. It is for the {up.part}."
        elif taken:
            msg = f"This is your {label}. You already took it today."
        elif med and not med.purpose:
            use = _explain_other(med.name)
            msg = f"This is your {label}, used for {use}." if use.lower() != "unknown" else f"This is your {label}."
        else:
            msg = f"This is your {label}."
        notes.append(f"Showed strip: matched {label}")
    elif cr and cr.status == "other" and cr.read_name:
        use = _explain_other(cr.read_name)
        if use.lower() == "unknown":
            msg = f"This looks like {cr.read_name}. It is not on your list. Do not take it before asking your doctor."
        else:
            msg = f"This is {cr.read_name}. It is not on your list. It is usually used for {use}. Do not take it before asking your doctor."
        notes.append(f"Showed strip: not on list ({cr.read_name})")
    else:
        msg = "I am not sure what this is. Please ask your family."
        notes.append("Showed strip: unsure")

    count = int(state.get("count") or 0) + 1
    many = bool(state.get("many")) and count < 6
    if many:
        msg = f"{msg} Show me the next one, or say stop."
    log.info("strip_result lang=%s msg=%r", t.lang, msg)
    return TurnOut(
        reply=translate_simple(msg, t.lang),
        agent="brain",
        state={"case_notes": notes[-10:], "many": many, "count": count if many else 0},
    )
