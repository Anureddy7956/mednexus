"""BRAIN v2: one LLM call decides the reply and actions; code enforces safety rules."""

import re

from .agents.common import TurnIn, TurnOut, doctor_name, simplify, split_sentences, translate_simple
from .config import settings
from .groq_client import GroqError, groq_json
from .prompts import BRAIN_SYSTEM, LANG_NAMES, SIMPLE_RULES, SMART_RULES
from .simple_check import has_numbers_or_jargon

ACTION_TYPES = ["open_camera", "propose_booking", "flag_for_doctor", "end_conversation"]

BRAIN_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["reply", "actions", "severity", "confidence", "case_notes"],
    "properties": {
        "reply": {"type": "string"},
        "actions": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["type", "camera_kind", "risk", "summary", "suggestion"],
                "properties": {
                    "type": {"type": "string", "enum": ACTION_TYPES},
                    "camera_kind": {"anyOf": [{"type": "string", "enum": ["STRIP", "REPORT", "SYMPTOM"]}, {"type": "null"}]},
                    "risk": {"anyOf": [{"type": "string", "enum": ["CRITICAL", "MODERATE", "LOW"]}, {"type": "null"}]},
                    "summary": {"type": "array", "items": {"type": "string"}},
                    "suggestion": {"anyOf": [{"type": "string"}, {"type": "null"}]},
                },
            },
        },
        "severity": {"anyOf": [{"type": "string", "enum": ["NOT_SERIOUS", "SEE_DOCTOR", "EMERGENCY"]}, {"type": "null"}]},
        "confidence": {"type": "number"},
        "case_notes": {"type": "array", "items": {"type": "string"}},
    },
}

DRUGS = [
    "paracetamol",
    "dolo",
    "crocin",
    "calpol",
    "ibuprofen",
    "combiflam",
    "brufen",
    "aspirin",
    "disprin",
    "amoxicillin",
    "azithromycin",
    "antibiotic",
    "cetirizine",
    "montair",
    "digene",
    "eno",
    "pantoprazole",
    "omeprazole",
    "diclofenac",
    "volini",
    "moov",
    "iodex",
    "vicks action",
    "benadryl",
    "cough syrup",
    "ors",
]

BOOKING_TRIGGERS = (
    "book",
    "appointment",
    "doctor",
    "ಬುಕ್",
    "ಡಾಕ್ಟರ್",
    "ವೈದ್ಯ",
    "बुक",
    "डॉक्टर",
    "अपॉइंटमेंट",
    "బుక్",
    "డాక్టర్",
    "பதிவு",
    "டாக்டர்",
)
SEV_RANK = {"NOT_SERIOUS": 1, "SEE_DOCTOR": 2, "EMERGENCY": 3}
DOCTOR_WORDS = ("doctor", "ವೈದ್ಯ", "डॉक्टर", "వైద్య", "மருத்துவ")
_WARN_PHRASES = ("do not take", "don't take", "not take", "avoid taking", "stop taking")
_TABLET_NOUNS = ("tablet", "tablets", "strip", "strips", "pill", "pills", "medicine", "medicines", "ointment", "cream", "gel", "capsule", "capsules", "syrup", "drops", "ಮಾತ್ರೆ", "गोली", "गोलियाँ", "మాత్ర", "మాత్రలు", "மாத்திரை")
_IDENTIFY_HINTS = ("which", "what is this", "for what", "many", "identify", "find", "scan", "show", "confused", "ಯಾವ", "कौन", "क्या", "ఏది", "எந்த")
_SCHEDULE_RE = re.compile(r"\b(did i take|have i taken|now|today|tonight|morning|afternoon|evening|night|when|give me|suggest|prescribe)\b")


def _strip_last_question(text: str) -> str:
    s = text.rstrip()
    if not s.endswith("?"):
        return text
    sents = split_sentences(s)
    if sents and sents[-1].endswith("?"):
        return " ".join(sents[:-1])
    return ""


def _meds_block(t: TurnIn) -> str:
    if not t.medicines:
        return "none added"
    by_med: dict[str, list[str]] = {}
    for d in t.today:
        by_med.setdefault(d.medicine_id, []).append(f"{d.part} {d.state}")
    lines = []
    for m in t.medicines:
        label = f"{m.purpose} tablet" if m.purpose else m.name
        today = ", ".join(by_med.get(m.id, [])) or "no dose today"
        lines.append(f"- {label} ({m.name}, {m.dose}): today {today}")
    return "\n".join(lines)


def build_messages(t: TurnIn) -> tuple[str, list[dict]]:
    lang_name = LANG_NAMES.get(t.lang, "English")
    style = (SIMPLE_RULES if t.mode == "simple" else SMART_RULES).format(lang=lang_name)
    system = BRAIN_SYSTEM.format(
        lang=lang_name,
        style=style,
        patient=t.patient_context or "Not provided",
        doctor=doctor_name(t.patient_context) or "NONE",
        medicines=_meds_block(t),
        case_notes="\n".join(f"- {n}" for n in t.state.get("case_notes", [])) or "none",
    )
    msgs = [{"role": m.role, "content": m.text} for m in t.history[-16:]]
    user = t.input.strip()
    if t.camera_result and t.camera_result.kind == "SYMPTOM":
        user = (user + " " if user else "") + "[I have shown the problem to the camera; the photo is saved for my doctor.]"
    msgs.append({"role": "user", "content": user or "[silence]"})
    return system, msgs


def _allowed_words(t: TurnIn, include_input: bool = False) -> set[str]:
    allowed = {"ors"}
    for m in t.medicines:
        allowed.add(m.name.lower())
        first = m.name.lower().split()[0]
        if first:
            allowed.add(first)
        if m.purpose:
            allowed.add(m.purpose.lower())
    if include_input:
        low_in = t.input.lower()
        for d in DRUGS:
            if re.search(rf"\b{re.escape(d)}\b", low_in):
                allowed.add(d)
    return allowed


def _disallowed_drugs(text: str, allowed: set[str]) -> list[str]:
    low = text.lower()
    found = []
    for d in DRUGS:
        if d in allowed:
            continue
        if re.search(rf"\b{re.escape(d)}\b", low):
            found.append(d)
    return found


def _call_brain(system: str, msgs: list[dict]) -> dict:
    try:
        return groq_json(settings().groq_chat_model, system, msgs, schema=BRAIN_SCHEMA, timeout=20, max_tokens=500)
    except GroqError:
        return groq_json(settings().groq_fast_model, system, msgs, schema=BRAIN_SCHEMA, timeout=20, max_tokens=500)


def _merge_notes(old: list[str], new: list[str]) -> list[str]:
    merged: list[str] = []
    for n in [*old, *new]:
        s = str(n).strip()
        if s and s not in merged:
            merged.append(s)
    return merged[-10:]


def run_brain(t: TurnIn) -> TurnOut:
    system, msgs = build_messages(t)
    out = _call_brain(system, msgs)
    reply = str(out.get("reply") or "").strip()

    # 1. No new medicine names (allow medicines the user already named).
    own = _allowed_words(t)
    low_in = t.input.lower()
    named = [d for d in DRUGS if re.search(rf"\b{re.escape(d)}\b", low_in) and d not in own]
    allowed = own | set(named)
    if _disallowed_drugs(reply, allowed):
        retry_msgs = [
            *msgs,
            {"role": "assistant", "content": reply},
            {"role": "system", "content": "Your last reply named a medicine. Rewrite the same reply without naming any medicine, tablet brand or drug."},
        ]
        try:
            out2 = _call_brain(system, retry_msgs)
            reply = str(out2.get("reply") or "").strip()
        except GroqError:
            pass
        if _disallowed_drugs(reply, allowed):
            sents = split_sentences(reply)
            kept = [s for s in sents if not _disallowed_drugs(s, allowed)]
            reply = " ".join(kept) or translate_simple("Please ask your doctor before taking any medicine.", t.lang)

    # 2. Plain speech (simple mode only).
    if t.mode == "simple" and has_numbers_or_jargon(reply):
        reply = simplify(reply, t.lang)

    # 3. Uncertain moves up.
    severity = out.get("severity")
    confidence = float(out.get("confidence") if out.get("confidence") is not None else 1.0)
    if severity == "SEE_DOCTOR" and confidence < 0.6:
        severity = "EMERGENCY"
    elif severity == "NOT_SERIOUS" and confidence < 0.6:
        severity = "SEE_DOCTOR"

    # 3b. Guard for someone else's medicine named by user.
    if named:
        warned = t.lang == "en" and any(w in reply.lower() for w in _WARN_PHRASES)
        if not warned:
            warn = translate_simple(f"Please do not take {named[0]} unless your doctor says so.", t.lang)
            reply = f"{warn} {reply}".strip()
        if SEV_RANK.get(severity or "", 0) < SEV_RANK["SEE_DOCTOR"]:
            severity = "SEE_DOCTOR"

    # 4. Actions -> TurnOut.
    camera = None
    confirm = None
    tail = None
    risk = None
    doctor_summary: list[str] = []
    suggestion = None
    end_conversation = False
    case_notes = _merge_notes([str(x) for x in t.state.get("case_notes", [])], [str(x) for x in (out.get("case_notes") or [])])
    booking_offered = bool(t.state.get("booking_offered"))
    booking_offered_severity = t.state.get("booking_offered_severity")
    doc = doctor_name(t.patient_context)
    low_in = t.input.lower()
    asked_for_booking = any(w in low_in for w in BOOKING_TRIGGERS)
    actions = out.get("actions") or []

    def booking_allowed() -> bool:
        if not booking_offered or asked_for_booking:
            return True
        return bool(severity and booking_offered_severity and SEV_RANK.get(severity, 0) > SEV_RANK.get(booking_offered_severity, 0))

    def offer_booking() -> None:
        nonlocal reply, confirm, tail, booking_offered, booking_offered_severity
        reply = _strip_last_question(reply)
        confirm = {"action": "book", "reason": (case_notes[0] if case_notes else t.input)[:200]}
        tail = translate_simple(f"Shall I book {doc}?", t.lang)
        booking_offered = True
        booking_offered_severity = severity

    for act in actions:
        atype = act.get("type")
        if atype == "open_camera" and camera is None and act.get("camera_kind"):
            camera = act["camera_kind"]
        elif atype == "propose_booking" and doc:
            if booking_allowed():
                offer_booking()
        elif atype == "flag_for_doctor":
            risk = act.get("risk") or risk
            if act.get("summary"):
                doctor_summary = [str(s) for s in act["summary"][:4]]
            suggestion = act.get("suggestion") or suggestion
        elif atype == "end_conversation":
            end_conversation = True

    # Rule 4: user asks to identify physical tablets/strips/medicines -> force STRIP camera.
    if (
        camera != "STRIP"
        and t.camera_result is None
        and any(n in low_in for n in _TABLET_NOUNS)
        and any(h in low_in for h in _IDENTIFY_HINTS)
        and not _SCHEDULE_RE.search(low_in)
    ):
        camera = "STRIP"
        reply = translate_simple(
            "Okay, I will open the camera. Show me the medicine strip and I will tell you what it is for.",
            t.lang,
        )
        tail = None
        confirm = None

    # Rule 1: offer booking in code if SEE_DOCTOR and AI forgot propose_booking.
    if doc and tail is None and severity == "SEE_DOCTOR" and booking_allowed():
        offer_booking()

    # Rule 2: no family doctor -> still say "see a doctor".
    if doc is None and severity == "SEE_DOCTOR" and not any(w in reply.lower() for w in DOCTOR_WORDS):
        see_doc = translate_simple("Please see a doctor soon.", t.lang)
        reply = f"{reply.rstrip()} {see_doc}".strip()

    # Rule 3: no health problem -> no severity.
    if not case_notes and not actions:
        severity = None

    # 5. Doctor sees serious cases.
    if severity in ("SEE_DOCTOR", "EMERGENCY") and not risk:
        risk = "CRITICAL" if severity == "EMERGENCY" else "MODERATE"
        if not doctor_summary:
            doctor_summary = case_notes[:4] or [f"Patient said: {t.input[:200]}"]

    # 6. State.
    return TurnOut(
        reply=reply,
        tail=tail,
        agent="brain",
        state={
            "case_notes": case_notes,
            "booking_offered": booking_offered,
            "booking_offered_severity": booking_offered_severity,
        },
        severity=severity,
        confidence=confidence,
        camera=camera,
        confirm=confirm,
        end_conversation=end_conversation,
        doctor_summary=doctor_summary,
        suggestion=suggestion,
        risk=risk,
    )
