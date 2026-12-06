"""Medicine & strip-check agent: builds replies in code from patient data."""

from ..config import settings
from ..groq_client import groq_json
from .common import TurnIn, TurnOut, doctor_name, translate_simple

USE_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["use"],
    "properties": {"use": {"type": "string"}},
}


def _med_label(name: str, purpose: str | None) -> str:
    return f"{purpose} tablet" if purpose else name


def _today_summary(t: TurnIn) -> TurnOut:
    due = [d for d in t.today if d.state in ("DUE", "MISSED")]
    upcoming = [d for d in t.today if d.state == "UPCOMING"]
    if due:
        items = ". ".join(f"Now: your {_med_label(d.name, d.purpose)}" for d in due[:3]) + "."
    elif upcoming:
        d = upcoming[0]
        items = f"Next is your {_med_label(d.name, d.purpose)} in the {d.part}."
    elif t.today:
        items = "You already took all your tablets today."
    else:
        items = "You have no tablets listed for today."
    return TurnOut(reply=translate_simple(items, t.lang), agent=None, state={})


def _explain_other(read_name: str) -> str:
    try:
        out = groq_json(
            settings().groq_fast_model,
            'In very simple words, what is this medicine usually used for? Answer with a 3-6 word phrase like "pain and fever", or "unknown". Return {"use": str}.',
            [{"role": "user", "content": read_name}],
            schema=USE_SCHEMA,
            timeout=6,
            max_tokens=40,
        )
        return str(out.get("use") or "unknown").strip()
    except Exception:
        return "unknown"


def run_medicine_advice(t: TurnIn) -> TurnOut:
    msg = "I cannot suggest a new medicine. If your doctor already gave you one for this, take it the way your doctor said."
    doc = doctor_name(t.patient_context)
    if doc:
        return TurnOut(
            reply=translate_simple(msg, t.lang),
            tail=translate_simple(f"Shall I book {doc}?", t.lang),
            agent=None,
            state={},
            confirm={"action": "book", "reason": t.input[:200]},
        )
    return TurnOut(
        reply=translate_simple(msg, t.lang),
        tail=translate_simple("Please see a doctor today.", t.lang),
        agent=None,
        state={},
        confirm=None,
    )


def run_medicine(t: TurnIn) -> TurnOut:
    state = dict(t.state or {})
    if t.camera_result is None:
        if state.get("intent") == "medicine_schedule":
            return _today_summary(t)
        reply = translate_simple("Show me the strip. I am opening the camera.", t.lang)
        return TurnOut(reply=reply, agent="medicine", state={"awaiting": "strip", "many": False, "count": 0}, camera="STRIP")

    cr = t.camera_result
    if cr.status == "match":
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
        else:
            msg = f"This is your {label}."
    elif cr.status == "other" and cr.read_name:
        use = _explain_other(cr.read_name)
        if use.lower() == "unknown":
            msg = "I am not sure what this is. Please ask your family."
        else:
            msg = f"This is not on your list. It is usually for {use}. Do not take it before asking your doctor."
    else:
        msg = "I am not sure what this is. Please ask your family."

    count = int(state.get("count") or 0) + 1
    many = bool(state.get("many")) and count < 6
    if many:
        msg = f"{msg} Show me the next one, or say stop."
        return TurnOut(reply=translate_simple(msg, t.lang), agent="medicine", state={"awaiting": None, "many": True, "count": count})
    return TurnOut(reply=translate_simple(msg, t.lang), agent=None, state={})
