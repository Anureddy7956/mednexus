"""Slot-filling symptom agent: one short question per turn, max 4 questions."""

from ..config import settings
from ..groq_client import groq_json
from ..prompts import LANG_NAMES, SIMPLE_STYLE
from .common import TurnIn, TurnOut, doctor_name, translate_simple

SLOTS = ("where", "since", "fever", "fall", "can_use", "worse")
DRUG_WORDS = ("paracetamol", "dolo", "crocin", "ibuprofen", "aspirin", "antibiotic", "tablet", "syrup", "ointment", "cream", "injection")


def _nullable_str() -> dict:
    return {"anyOf": [{"type": "string"}, {"type": "null"}]}


SYMPTOM_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["next_question", "slot", "filled", "needs_photo", "done", "result"],
    "properties": {
        "next_question": _nullable_str(),
        "slot": {"anyOf": [{"type": "string", "enum": list(SLOTS)}, {"type": "null"}]},
        "filled": {
            "type": "object",
            "additionalProperties": False,
            "required": list(SLOTS),
            "properties": {s: _nullable_str() for s in SLOTS},
        },
        "needs_photo": {"type": "boolean"},
        "done": {"type": "boolean"},
        "result": {
            "anyOf": [
                {"type": "null"},
                {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["severity", "first_aid", "doctor_type", "when", "confidence", "doctor_summary", "suggestion"],
                    "properties": {
                        "severity": {"type": "string", "enum": ["NOT_SERIOUS", "SEE_DOCTOR", "EMERGENCY"]},
                        "first_aid": {"type": "string"},
                        "doctor_type": _nullable_str(),
                        "when": {"anyOf": [{"type": "string", "enum": ["today", "this week", "if not better in two days"]}, {"type": "null"}]},
                        "confidence": {"type": "number"},
                        "doctor_summary": {"type": "array", "items": {"type": "string"}},
                        "suggestion": _nullable_str(),
                    },
                },
            ]
        },
    },
}


def _safe_first_aid(text: str) -> str:
    low = text.lower()
    if any(w in low for w in DRUG_WORDS):
        return "Rest, and keep the area clean."
    return text


def run_symptom(t: TurnIn) -> TurnOut:
    state = dict(t.state or {})
    answers = dict(state.get("answers") or {})
    complaint = state.get("complaint") or t.input
    asked = int(state.get("asked") or 0)
    photo = bool(state.get("photo"))
    awaiting = state.get("awaiting")

    if t.camera_result and t.camera_result.kind == "SYMPTOM":
        photo = True
        answers["photo"] = "saved"
        awaiting = None
    elif awaiting and t.input:
        answers[awaiting] = t.input
        awaiting = None

    lang_name = LANG_NAMES.get(t.lang, "English")
    style = SIMPLE_STYLE.format(lang=lang_name) if t.mode == "simple" else f"Reply in {lang_name} in short plain sentences."
    meds_line = ", ".join(m.purpose or m.name for m in t.medicines) or "None"
    system = f"""{style}

You are gathering symptom details one short question at a time.
Slots in order (skip already answered): where (body part), since (since when), fever (any fever), fall (fell or got hurt), can_use (can walk/move it), worse (getting worse).
Ask at most 4 questions total (asked so far: {asked}).
Hard rules:
- Never diagnose or prescribe. First aid must NEVER name any medicine, tablet, syrup, ointment, or cream.
- Set needs_photo=true only if seeing a visible swelling/rash/wound would help and photo is not yet taken (photo={photo}).
- If asked >= 4 or you have enough information, set done=true and fill result.
Patient context: {t.patient_context or 'None'}
Medicines: {meds_line}"""

    prompt = f"Complaint: {complaint}\nAnswers so far: {answers}\nLatest input: {t.input}"
    out = groq_json(settings().groq_chat_model, system, [{"role": "user", "content": prompt}], schema=SYMPTOM_SCHEMA, timeout=20)

    for k, v in (out.get("filled") or {}).items():
        if v:
            answers[k] = v

    if out.get("needs_photo") and not photo:
        new_state = {"complaint": complaint, "answers": answers, "awaiting": None, "asked": asked, "photo": True}
        reply = translate_simple("Please show it to me. I am opening the camera.", t.lang)
        return TurnOut(reply=reply, agent="symptom", state=new_state, camera="SYMPTOM")

    done = bool(out.get("done")) or asked >= 4 or not out.get("next_question")
    if not done:
        slot = out.get("slot") or next((s for s in SLOTS if s not in answers), "worse")
        new_state = {"complaint": complaint, "answers": answers, "awaiting": slot, "asked": asked + 1, "photo": photo}
        return TurnOut(reply=str(out["next_question"]), agent="symptom", state=new_state)

    res = out.get("result") or {}
    severity = res.get("severity") or "SEE_DOCTOR"
    first_aid = _safe_first_aid(str(res.get("first_aid") or "Rest and take care."))
    doc_type = res.get("doctor_type")
    when = res.get("when")
    confidence = float(res.get("confidence") if res.get("confidence") is not None else 0.8)
    summary = [str(s) for s in (res.get("doctor_summary") or [])]
    suggestion = res.get("suggestion")

    parts = [first_aid]
    if doc_type and when:
        parts.append(translate_simple(f"You should see the {doc_type} {when}.", t.lang))
    elif when:
        parts.append(translate_simple(f"Please see your doctor {when}.", t.lang))

    confirm = None
    if severity == "SEE_DOCTOR":
        confirm = {"action": "book", "reason": complaint}
        doc = doctor_name(t.patient_context) or "your family doctor"
        parts.append(translate_simple(f"Shall I book {doc}?", t.lang))

    return TurnOut(
        reply=" ".join(p.strip() for p in parts if p.strip()),
        agent=None,
        state={},
        severity=severity,
        confidence=confidence,
        confirm=confirm,
        doctor_summary=summary,
        suggestion=suggestion,
    )
