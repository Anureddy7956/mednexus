#!/usr/bin/env bash
# Serve supabase/functions on http://localhost:9000/<function>/... in Supabase's real edge
# runtime (Docker), as a restricted user worker like hosted Supabase. Catches problems that
# plain `deno run` hides (for example Deno.env.set is not allowed there).
#   SUPABASE_DB_URL=postgresql://... scripts/edge-runtime-serve.sh     # runs in the background
#   docker logs mednexus-edge                                          # function logs
#   docker rm -f mednexus-edge                                         # stop
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IMAGE="${EDGE_RUNTIME_IMAGE:-public.ecr.aws/supabase/edge-runtime:v1.79.5}"
docker rm -f mednexus-edge >/dev/null 2>&1 || true
docker run -d --name mednexus-edge --network host \
  -e SUPABASE_DB_URL -e SUPABASE_URL="${SUPABASE_URL:-http://localhost}" \
  -e SUPABASE_SERVICE_ROLE_KEY="${SUPABASE_SERVICE_ROLE_KEY:-local-test-key}" \
  -v "$ROOT/supabase/functions:/home/deno/functions:ro" \
  -v "$ROOT/scripts/edge-runtime:/home/deno/main:ro" \
  "$IMAGE" start --main-service /home/deno/main -p 9000 > /dev/null
echo "Edge runtime on http://localhost:9000 (container mednexus-edge)"
