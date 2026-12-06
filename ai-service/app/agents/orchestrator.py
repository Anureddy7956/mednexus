"""Orchestrator: camera results go to deterministic handlers; everything else goes to the brain."""

from ..brain import run_brain
from .common import TurnIn, TurnOut
from .medicine import run_strip_result
from .report import run_report_result


def run_turn(t: TurnIn) -> TurnOut:
    cr = t.camera_result
    if cr and cr.kind == "STRIP":
        out = run_strip_result(t)
    elif cr and cr.kind == "REPORT":
        out = run_report_result(t)
    else:
        out = run_brain(t)
    if out.tail:
        out.reply = f"{out.reply.rstrip()} {out.tail.strip()}".strip()
        out.tail = None
    if out.severity == "EMERGENCY" and not out.risk:
        out.risk = "CRITICAL"
    return out
