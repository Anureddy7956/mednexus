"""Booking agent: asks yes/no to book the patient's family doctor."""

from .common import TurnIn, TurnOut, doctor_name, translate_simple


def run_booking(t: TurnIn) -> TurnOut:
    doc = doctor_name(t.patient_context)
    if not doc:
        msg = "You have not added a family doctor yet. Please ask your family to add one."
        return TurnOut(reply=translate_simple(msg, t.lang), agent=None, state={})
    msg = f"Shall I book {doc} for you?"
    return TurnOut(
        reply="",
        tail=translate_simple(msg, t.lang),
        agent=None,
        state={},
        confirm={"action": "book", "reason": t.input[:200]},
    )
