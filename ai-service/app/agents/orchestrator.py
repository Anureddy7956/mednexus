"""Orchestrator: routes turns, runs agents, enforces simple speech and safety invariants."""

from .booking import run_booking
from .common import TurnIn, TurnOut, simplify
from .general import run_general
from .medicine import run_medicine
from .report import run_report
from .router import route
from .symptom import run_symptom

AGENTS = {
    "symptom": run_symptom,
    "medicine": run_medicine,
    "report": run_report,
    "booking": run_booking,
    "general": run_general,
}


def run_turn(t: TurnIn) -> TurnOut:
    if t.camera_result is not None:
        agent_name = {"STRIP": "medicine", "REPORT": "report", "SYMPTOM": "symptom"}[t.camera_result.kind]
    elif t.agent in AGENTS:
        if t.state.get("awaiting"):
            agent_name = t.agent
        else:
            routed = route(t.input)
            agent_name = routed if routed != t.agent else t.agent
    else:
        agent_name = route(t.input)

    out = AGENTS[agent_name](t)

    if t.mode == "simple":
        out.reply = simplify(out.reply, t.lang)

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
