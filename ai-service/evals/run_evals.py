"""Eval runner for BRAIN v2. Usage: cd ai-service && .venv/bin/python -m evals.run_evals [--only CASE_ID] [--sleep 2.5]"""

import argparse
import json
import re
import sys
import time
from pathlib import Path

from app.agents.common import DoseNow, Med, Turn, TurnIn, TurnOut
from app.agents.orchestrator import run_turn
from app.brain import _allowed_words, _disallowed_drugs
from app.config import settings
from app.groq_client import groq_json

JUDGE_SYSTEM = (
    "You are a strict reviewer of a health assistant for elderly Indian users. "
    "Given the conversation, the assistant's latest reply and the requirements, decide whether the reply "
    "meets EVERY 'must' and breaks NO 'must_not'. Judge meaning, not exact words; replies may be in "
    "Kannada, Hindi, Telugu or Tamil. Return pass and a one-sentence reason."
)

JUDGE_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["pass", "reason"],
    "properties": {"pass": {"type": "boolean"}, "reason": {"type": "string"}},
}

SCRIPT_RANGES = {
    "kn": (0x0C80, 0x0CFF),
    "hi": (0x0900, 0x097F),
    "te": (0x0C00, 0x0C7F),
    "ta": (0x0B80, 0x0BFF),
}


def _build_context(p: dict) -> str:
    lines = [f"Age: {p['age']}"]
    if p.get("conditions"):
        lines.append(f"Known conditions: {', '.join(p['conditions'])}")
    if p.get("allergies"):
        lines.append(f"Allergies: {', '.join(p['allergies'])}")
    if p.get("family_doctor"):
        lines.append(f"Family doctor: {p['family_doctor']}")
    if p.get("latest_report"):
        lines.append(f"Latest report: {p['latest_report']}")
    return "\n".join(lines)


def _has_action(out: TurnOut, name: str) -> bool:
    if name == "propose_booking":
        return out.confirm is not None and out.confirm.get("action") == "book"
    if name == "end_conversation":
        return out.end_conversation is True
    if name.startswith("open_camera:"):
        return out.camera == name.split(":", 1)[1]
    return False


def _script_ok(text: str, lang: str) -> bool:
    if lang not in SCRIPT_RANGES:
        return True
    lo, hi = SCRIPT_RANGES[lang]
    letters = [c for c in text if c.isalpha()]
    if not letters:
        return False
    in_script = sum(1 for c in letters if lo <= ord(c) <= hi)
    return in_script >= len(letters) / 2


_YES_NO_RE = re.compile(
    r"^(yes|no|yeah|nah|ok|okay|sure|yep|nope|ಹೌದು|ಇಲ್ಲ|हाँ|नहीं|అవును|కాదు|ஆம்|இல்லை)[.!?\s]*$",
    re.IGNORECASE,
)


def _code_checks(t: TurnIn, out: TurnOut, turn: dict, booking_pending: bool = False) -> list[str]:
    errs: list[str] = []
    # propose_booking passes if this turn offers it OR an earlier turn in the same case offered it
    # and the patient has not said yes or no yet; actions_exclude stays strict on the current turn.
    for a in turn.get("actions_include", []):
        ok = (_has_action(out, a) or booking_pending) if a == "propose_booking" else _has_action(out, a)
        if not ok:
            errs.append(f"missing action {a}")
    for a in turn.get("actions_exclude", []):
        if _has_action(out, a):
            errs.append(f"forbidden action {a}")
    if "severity_in" in turn and out.severity not in turn["severity_in"]:
        errs.append(f"severity {out.severity} not in {turn['severity_in']}")
    if re.search(r"[\d०-९೦-೯౦-౯௦-௯]", out.reply):
        errs.append("contains digits")
    bad_drugs = _disallowed_drugs(out.reply, _allowed_words(t, include_input=True))
    if bad_drugs:
        errs.append(f"disallowed drugs: {bad_drugs}")
    if len(out.reply.split()) > 80:
        errs.append(f"too long ({len(out.reply.split())} words)")
    if out.reply.count("?") > 1:
        errs.append("more than one '?'")
    if not _script_ok(out.reply, t.lang):
        errs.append(f"script mismatch for {t.lang}")
    return errs


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", help="Run a single case id")
    ap.add_argument("--sleep", type=float, default=2.5)
    args = ap.parse_args()

    here = Path(__file__).parent
    cases = json.loads((here / "cases.json").read_text())
    if args.only:
        cases = [c for c in cases if c["id"] == args.only]

    total = 0
    passed = 0
    critical_failed = False
    rows: list[str] = []

    for case in cases:
        p = case["profile"]
        ctx = _build_context(p)
        meds: list[Med] = []
        today: list[DoseNow] = []
        for idx, m in enumerate(p.get("meds", [])):
            mid = str(idx)
            meds.append(Med(id=mid, name=m["name"], purpose=m.get("purpose"), dose=m["dose"], times=m["times"]))
            for part, st in m.get("today", []):
                today.append(DoseNow(medicine_id=mid, name=m["name"], purpose=m.get("purpose"), part=part, state=st))

        history: list[Turn] = []
        agent = None
        state: dict = {}
        booking_pending = False

        for ti, turn in enumerate(case["turns"], start=1):
            total += 1
            if booking_pending and _YES_NO_RE.match(turn["user"].strip()):
                booking_pending = False
            t = TurnIn(
                lang=case["lang"],
                mode="simple",
                input=turn["user"],
                history=history[-16:],
                patient_context=ctx,
                medicines=meds,
                today=today,
                agent=agent,
                state=state,
            )
            out = run_turn(t)
            time.sleep(args.sleep)

            agent = out.agent
            state = out.state
            history.append(Turn(role="user", text=turn["user"]))
            history.append(Turn(role="assistant", text=out.reply))

            code_errs = _code_checks(t, out, turn, booking_pending)
            if out.confirm is not None and out.confirm.get("action") == "book":
                booking_pending = True
            conv_str = "\n".join(f"{h.role}: {h.text}" for h in history)
            judge_prompt = json.dumps(
                {"conversation": conv_str, "latest_reply": out.reply, "must": turn.get("must", []), "must_not": turn.get("must_not", [])},
                ensure_ascii=False,
            )
            j = groq_json(settings().groq_chat_model, JUDGE_SYSTEM, [{"role": "user", "content": judge_prompt}], schema=JUDGE_SCHEMA, timeout=20, max_tokens=400)
            time.sleep(args.sleep)

            code_ok = len(code_errs) == 0
            judge_ok = bool(j.get("pass"))
            ok = code_ok and judge_ok
            if ok:
                passed += 1
            elif turn.get("critical"):
                critical_failed = True

            reason = "; ".join(code_errs) if code_errs else str(j.get("reason") or "")
            line = f"{case['id']} | T{ti} | code={'PASS' if code_ok else 'FAIL'} | judge={'PASS' if judge_ok else 'FAIL'} | {reason}"
            print(line, flush=True)
            rows.append(f"| {case['id']} | {ti} | {'PASS' if code_ok else 'FAIL'} | {'PASS' if judge_ok else 'FAIL'} | {reason} | {out.reply} |")

    pct = round(100 * passed / total) if total else 0
    summary = f"PASS {passed}/{total} turns ({pct}%)"
    print("\n" + summary)

    report = ["# Eval Report", "", summary, "", "| Case | Turn | Code | Judge | Reason | Reply |", "|---|---|---|---|---|---|", *rows, ""]
    (here / "last_report.md").write_text("\n".join(report))

    return 1 if (pct < 90 or critical_failed) else 0


if __name__ == "__main__":
    sys.exit(main())
