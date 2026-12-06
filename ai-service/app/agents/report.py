"""Report camera-result handler: plain, number-free summary."""

from .common import TurnIn, TurnOut, translate_simple


def run_report_result(t: TurnIn) -> TurnOut:
    notes: list[str] = [str(n) for n in (t.state or {}).get("case_notes", [])]
    notes.append("Showed a report")
    has_abnormal = False
    for line in t.patient_context.splitlines():
        if line.startswith("Latest report:") or line.startswith("Recent out-of-range lab values:"):
            val = line.split(":", 1)[1].strip().lower()
            if val and val != "all normal":
                has_abnormal = True

    msg = "Some values are a little high. I have sent it to your doctor." if has_abnormal else "Your report looks okay. Your doctor will also see it."
    return TurnOut(reply=translate_simple(msg, t.lang), agent="brain", state={"case_notes": notes[-10:]})
