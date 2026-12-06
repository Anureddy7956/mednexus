"""Conversational symptom agent: one Groq call per turn, sees conversation history."""

from ..config import settings
from ..groq_client import groq_json
from ..prompts import LANG_NAMES, SIMPLE_STYLE
from .common import TurnIn, TurnOut, doctor_name, translate_simple

DRUG_WORDS = (
    "paracetamol",
    "dolo",
    "crocin",
    "calpol",
    "ibuprofen",
    "combiflam",
    "aspirin",
    "antibiotic",
    "tablet",
    "capsule",
    "syrup",
    "ointment",
    "cream",
    "gel",
    "injection",
    "drops",
)


def _nullable_str() -> dict:
    return {"anyOf": [{"type": "string"}, {"type": "null"}]}


SYMPTOM_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": [
        "action",
        "new_topic",
        "question",
        "first_aid",
        "mention_own_medicine",
        "severity",
        "doctor_type",
        "when",
        "warning_signs",
        "confidence",
        "facts",
        "doctor_summary",
        "suggestion",
    ],
    "properties": {
        "action": {"type": "string", "enum": ["answer", "ask", "show_photo"]},
        "new_topic": {"type": "boolean"},
        "question": _nullable_str(),
        "first_aid": {"type": "array", "items": {"type": "string"}},
        "mention_own_medicine": {"type": "boolean"},
        "severity": {"type": "string", "enum": ["NOT_SERIOUS", "SEE_DOCTOR", "EMERGENCY"]},
        "doctor_type": _nullable_str(),
        "when": {"anyOf": [{"type": "string", "enum": ["now", "today", "this week", "if not better in two days"]}, {"type": "null"}]},
        "warning_signs": _nullable_str(),
        "confidence": {"type": "number"},
        "facts": {"type": "array", "items": {"type": "string"}},
        "doctor_summary": {"type": "array", "items": {"type": "string"}},
        "suggestion": _nullable_str(),
    },
}


def _punct(text: str) -> str:
    s = text.strip()
    return s if not s or s[-1] in ".?!।" else f"{s}."


def _has_drug(text: str) -> bool:
    low = text.lower()
    return any(w in low for w in DRUG_WORDS)


def _filter_first_aid(steps: list[str], lang: str) -> list[str]:
    clean = [_punct(s) for s in steps if s.strip() and not _has_drug(s)]
    if clean:
        return clean
    return [translate_simple("Rest well.", lang), translate_simple("Drink plenty of water.", lang)]


def run_symptom(t: TurnIn) -> TurnOut:
    state = dict(t.state or {})
    complaint = str(state.get("complaint") or "")
    questions_asked = int(state.get("questions_asked") or 0)
    facts: list[str] = [str(f) for f in (state.get("facts") or [])]
    advice_given: list[str] = [str(a) for a in (state.get("advice_given") or [])]
    photo = bool(state.get("photo"))
    if t.camera_result and t.camera_result.kind == "SYMPTOM":
        photo = True

    lang_name = LANG_NAMES.get(t.lang, "English")
    style = SIMPLE_STYLE.format(lang=lang_name) if t.mode == "simple" else f"Reply in {lang_name} in short plain sentences."
    meds = ", ".join(m.purpose or m.name for m in t.medicines) or "None"

    system = f"""{style}

You are a caring, practical health helper for Indian families. Act like an experienced nurse on the phone.

When to ANSWER now (action="answer"):
- The user asks what to do, for first aid, advice, or help → ALWAYS answer now. Never reply with only a question.
- Common clear problems (fever, cold, cough, headache, body pain, loose motions, vomiting, acidity,
  small cut, small burn, sprain, insect bite) → answer now.
- You already asked 2 questions for this problem (questions_left = 0) → answer now.
- If the user adds more symptoms (for example 'too', 'also', 'and', or a new complaint while a problem is open), treat them as part of the SAME illness. Answer now (action='answer') with first aid for the NEW symptoms first. Do not repeat anything in advice_given. Update facts and doctor_summary with all symptoms together.

When to ASK (action="ask"): only if one answer would change how urgent this is. Ask ONE question,
specific to THIS problem. Never ask something the conversation already answered.
Good questions:
- fever: "How many days have you had fever?", "Any trouble breathing, a stiff neck, a rash, or feeling confused?"
- cough / sore throat: "Is it hard to breathe, or is there blood in the cough?"
- injury, swelling or pain in a limb: "Did you fall or hit it?", "Can you walk on it?"
- stomach / vomiting / loose motions: "Can you drink water and keep it down?", "Any blood?"
- dizziness: "Did you faint, or does one side of your body feel weak?"
Never ask "where does it hurt" if the body part was said or the problem is not pain.

show_photo: only for a visible problem (swelling, rash, wound, burn) when no photo was taken yet (photo_taken={photo}).

first_aid: ALWAYS give 2-4 short, real, practical home-care steps for this problem, even when you ask a question.
Examples, fever: drink plenty of water or buttermilk, rest, wear light clothes, wipe the body with a cloth
dipped in normal (not cold) water. Swollen knee after a fall: rest it, keep it raised on a pillow,
put a cold cloth on it for a short while, don't massage it.
Cough or itchy throat: sip warm water, gargle with warm salt water, take honey with warm water, avoid cold drinks and dust.
Never name or suggest any medicine, tablet, syrup, cream or injection in first_aid.
mention_own_medicine: true only for fever or pain when severity is not EMERGENCY (the app then reminds them
they may take a tablet their own doctor already gave them for this).

warning_signs: one short sentence saying when to go to hospital at once, specific to this problem
(fever: "If breathing is hard, the neck is stiff or they get confused, go to hospital at once.").

severity: NOT_SERIOUS (home care is enough), SEE_DOCTOR, EMERGENCY. If the patient is 60 or older
(see context) and has high fever, a fall, or dizziness → at least SEE_DOCTOR, when="today".
If you are unsure, choose the more serious level and lower the confidence.

new_topic is true ONLY for an unrelated problem (for example fever, then a fall). Extra symptoms of the same illness (fever, then cough and sore throat) are NOT a new topic.

facts: short facts learned so far (e.g. "fever since morning", "fell yesterday").
doctor_summary: 1-4 short English bullets for the family doctor (facts only, no diagnosis).
Never diagnose a disease and never prescribe.
Always speak directly to the patient as 'you', never 'they' or 'the patient' (except in doctor_summary).

Patient context: {t.patient_context or "None"}
Patient's own medicines (by purpose): {meds}
Current problem: {complaint or "none yet"}
Known facts: {facts}
Advice already given: {advice_given}
All symptoms so far: {facts}
questions_left: {max(0, 2 - questions_asked)}"""

    messages = [{"role": m.role, "content": m.text} for m in t.history[-8:]]
    user_text = f"I showed you the photo. {t.input}".strip() if (t.camera_result and t.camera_result.kind == "SYMPTOM") else t.input
    messages.append({"role": "user", "content": user_text or "Please check."})

    out = groq_json(settings().groq_chat_model, system, messages, schema=SYMPTOM_SCHEMA, timeout=20)

    # 1. new_topic resets state
    if out.get("new_topic"):
        complaint = t.input
        questions_asked = 0
        facts = []
        advice_given = []

    # 2. Merge complaint & facts (max 8, no duplicates)
    complaint = complaint or t.input
    for f in out.get("facts") or []:
        fs = str(f).strip()
        if fs and fs not in facts:
            facts.append(fs)
    facts = facts[:8]

    # 3. Question limit & drug-word check in code
    action = str(out.get("action") or "answer")
    question = str(out.get("question") or "").strip()
    if action == "ask" and (questions_asked >= 2 or not question or _has_drug(question)):
        action = "answer"
        question = ""

    # 4. Drug check per step, and avoid repeating advice_given
    steps = _filter_first_aid([str(s) for s in (out.get("first_aid") or [])], t.lang)
    prev_norm = {a.strip().rstrip(".?!।").lower() for a in advice_given}
    fresh_steps = [s for s in steps if s.strip().rstrip(".?!।").lower() not in prev_norm]
    if fresh_steps:
        steps = fresh_steps

    # 5. show_photo
    if action == "show_photo" and not photo:
        reply = translate_simple("Please show it to me. I am opening the camera.", t.lang)
        new_state = {
            "complaint": complaint,
            "questions_asked": questions_asked,
            "facts": facts,
            "advice_given": advice_given,
            "photo": True,
            "awaiting": "photo",
        }
        return TurnOut(reply=reply, agent="symptom", state=new_state, camera="SYMPTOM")

    # 6. ask
    if action == "ask" and question:
        reply = " ".join([*steps[:2], question])
        new_state = {
            "complaint": complaint,
            "questions_asked": questions_asked + 1,
            "facts": facts,
            "advice_given": advice_given,
            "photo": photo,
            "awaiting": "answer",
        }
        return TurnOut(reply=reply, agent="symptom", state=new_state, severity=None)

    # 7. answer — keep case open (agent="symptom", awaiting=None) for follow-ups
    spoken_steps = steps[:3]
    parts = list(spoken_steps)
    if out.get("mention_own_medicine"):
        parts.append(translate_simple("If your doctor already gave you a tablet for this, take it the way your doctor said.", t.lang))

    severity = out.get("severity") or "SEE_DOCTOR"
    doc = doctor_name(t.patient_context)
    when = out.get("when")
    if when and not (severity == "SEE_DOCTOR" and not doc):
        doc_type = out.get("doctor_type") or "doctor"
        parts.append(translate_simple(f"You should see the {doc_type} {when}.", t.lang))
    if out.get("warning_signs"):
        parts.append(str(out["warning_signs"]).strip())

    confirm = None
    tail = None
    if severity == "SEE_DOCTOR":
        if doc:
            confirm = {"action": "book", "reason": complaint}
            tail = translate_simple(f"Shall I book {doc}?", t.lang)
        else:
            tail = translate_simple(f"Please see a doctor {when or 'today'}.", t.lang)

    merged_advice = list(advice_given)
    for s in spoken_steps:
        if s not in merged_advice:
            merged_advice.append(s)

    new_state = {
        "complaint": complaint,
        "questions_asked": questions_asked,
        "facts": facts,
        "advice_given": merged_advice[:6],
        "photo": photo,
        "awaiting": None,
    }

    return TurnOut(
        reply=" ".join(_punct(p) for p in parts if p),
        tail=tail,
        agent="symptom",
        state=new_state,
        severity=severity,
        confidence=float(out.get("confidence") if out.get("confidence") is not None else 0.8),
        confirm=confirm,
        doctor_summary=[str(s) for s in (out.get("doctor_summary") or [])],
        suggestion=out.get("suggestion"),
    )
