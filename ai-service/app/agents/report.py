"""Report agent: opens live camera for reports and gives number-free summaries."""

from .common import TurnIn, TurnOut, translate_simple


def run_report(t: TurnIn) -> TurnOut:
    low = t.input.lower()
    if t.camera_result is None and not any(k in low for k in ("last", "previous", "earlier")):
        reply = translate_simple("Show me the report. I am opening the camera.", t.lang)
        return TurnOut(reply=reply, agent="report", state={"awaiting": "report"}, camera="REPORT")

    has_abnormal = False
    for line in t.patient_context.splitlines():
        if line.startswith("Latest report:") or line.startswith("Recent out-of-range lab values:"):
            val = line.split(":", 1)[1].strip().lower()
            if val and val != "all normal":
                has_abnormal = True

    msg = "Some values are a little high. I have sent it to your doctor." if has_abnormal else "Your report looks okay. Your doctor will also see it."
    return TurnOut(reply=translate_simple(msg, t.lang), agent=None, state={})
