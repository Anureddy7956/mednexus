#!/usr/bin/env bash
# Smoke test for the MedNexus API using the synthetic seed users (never real data).
#   scripts/smoke-api.sh http://localhost:8000/api            # full test, including writes
#   READONLY=1 scripts/smoke-api.sh https://<ref>.supabase.co/functions/v1/api
set -euo pipefail
B="${1:?usage: smoke-api.sh <base-url>}"
fail=0
check() { # name expected actual
  if [ "$2" = "$3" ]; then echo "  ✓ $1"; else echo "  ✗ $1 (expected $2, got $3)"; fail=1; fi
}
code() { curl -s -o /dev/null -w "%{http_code}" "$@"; }
login() {
  curl -s -X POST "$B/v1/auth/dev-login" -H 'content-type: application/json' -d "{\"phone\":\"$1\"}" |
    python3 -c "import json,sys;print(json.load(sys.stdin).get('token',''))"
}
json_len() { python3 -c "import json,sys;print(len(json.load(sys.stdin)))"; }

echo "MedNexus API smoke test: $B"
check "health" 200 "$(code "$B/health")"
check "requests without a session are refused" 401 "$(code "$B/v1/me")"
check "numbers not on the test list are refused" 403 "$(code -X POST "$B/v1/auth/dev-login" -H 'content-type: application/json' -d '{"phone":"+919812345678"}')"

AMMA=$(login +919000000010); SON=$(login +919000000011); DOC=$(login +919000000001)
check "seed users can sign in" yes "$([ -n "$AMMA" ] && [ -n "$SON" ] && [ -n "$DOC" ] && echo yes || echo no)"
H() { echo "authorization: Bearer $1"; }

uid() { curl -s -X POST "$B/v1/auth/dev-login" -H 'content-type: application/json' -d "{\"phone\":\"$1\"}" | python3 -c "import json,sys;print(json.load(sys.stdin).get('user',{}).get('id',''))"; }
check "a number typed without +91 is the same account" "$(uid +919000000010)" "$(uid '90000 00010')"
check "profile" 200 "$(code "$B/v1/me" -H "$(H "$AMMA")")"
check "Amma has at least 3 doses today" yes "$(curl -s "$B/v1/medicines/today" -H "$(H "$AMMA")" | python3 -c "import json,sys;print('yes' if len(json.load(sys.stdin))>=3 else 'no')")"
check "son sees Amma's medicines (accepted family link)" 200 "$(code "$B/v1/medicines?patientId=seed_amma" -H "$(H "$SON")")"
check "family doctor sees his patient" 200 "$(code "$B/v1/medicines?patientId=seed_amma" -H "$(H "$DOC")")"
check "Amma cannot see her son's records (no consent)" 403 "$(code "$B/v1/medicines?patientId=seed_arjun" -H "$(H "$AMMA")")"
check "family list" 200 "$(code "$B/v1/family" -H "$(H "$SON")")"
check "timeline" 200 "$(code "$B/v1/timeline" -H "$(H "$AMMA")")"
check "notifications" 200 "$(code "$B/v1/notifications" -H "$(H "$AMMA")")"
check "appointments" 200 "$(code "$B/v1/appointments" -H "$(H "$AMMA")")"
check "doctor list" 200 "$(code "$B/v1/doctors" -H "$(H "$AMMA")")"

if [ "${READONLY:-0}" != "1" ]; then
  before=$(curl -s "$B/v1/medicines/today?patientId=seed_amma" -H "$(H "$SON")" | json_len)
  check "son adds a medicine for Amma" 201 "$(code -X POST "$B/v1/medicines" -H "$(H "$SON")" -H 'content-type: application/json' -d '{"patientId":"seed_amma","name":"Vitamin D (smoke)","dose":"1 tab","times":["08:00"]}')"
  after=$(curl -s "$B/v1/medicines/today?patientId=seed_amma" -H "$(H "$SON")" | json_len)
  check "the new dose shows up" "$((before + 1))" "$after"
fi

[ "$fail" = 0 ] && echo "All checks passed." || { echo "Some checks failed."; exit 1; }
