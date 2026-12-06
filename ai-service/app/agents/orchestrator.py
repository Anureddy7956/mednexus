"""Orchestrator: routes turns, runs agents, enforces simple speech and safety invariants."""

from .booking import run_booking
from .common import TurnIn, TurnOut, simplify
from .general import run_general
from .medicine import run_medicine, run_medicine_advice
from .report import run_report
from .router import route
from .symptom import run_symptom

AGENTS = {
    "symptom": run_symptom,
    "medicine_identify": run_medicine,
    "medicine_schedule": run_medicine,
    "medicine_advice": run_medicine_advice,
    "report": run_report,
    "booking": run_booking,
    "general": run_general,
}


def run_turn(t: TurnIn) -> TurnOut:
    if t.camera_result is not None:
        agent_name = {"STRIP": "medicine_identify", "REPORT": "report", "SYMPTOM": "symptom"}[t.camera_result.kind]
    elif t.agent == "medicine" and t.state.get("awaiting") == "strip":
        # User spoke instead of showing a strip: ignore old state and route freshly.
        t = t.model_copy(update={"agent": None, "state": {}})
        agent_name = route(t.input)
    elif t.agent == "symptom" and t.state.get("awaiting"):
        agent_name = "symptom"
    elif t.agent == "symptom":
        routed = route(t.input)
        agent_name = "symptom" if routed == "symptom" else routed
    else:
        agent_name = route(t.input)

    if agent_name in ("medicine_identify", "medicine_schedule"):
        t = t.model_copy(update={"state": {**(t.state or {}), "intent": agent_name}})

    out = AGENTS[agent_name](t)

    if t.mode == "simple":
        out.reply = simplify(out.reply, t.lang)

    if out.tail:
        out.reply = f"{out.reply.rstrip()} {out.tail.strip()}".strip()
        out.tail = None

    # Safety in code: uncertain moves up, never down.
    if out.severity == "SEE_DOCTOR" and out.confidence < 0.6:
        out.severity = "EMERGENCY"
    elif out.severity == "NOT_SERIOUS" and out.confidence < 0.6:
        out.severity = "SEE_DOCTOR"

    if out.severity in ("SEE_DOCTOR", "EMERGENCY") or out.confidence < 0.6:
        if not out.risk:
            out.risk = "CRITICAL" if out.severity == "EMERGENCY" else "MODERATE"
        if not out.doctor_summary:
            out.doctor_summary = [f"Patient said: {t.input[:200]}"]

    return out
