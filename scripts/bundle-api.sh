#!/usr/bin/env bash
# Bundles backend/src into one file for the Supabase api function.
# Supabase's uploader only follows imports with file extensions, and backend/src uses
# extensionless ones (Node style), so the function loads this bundle instead.
# npm packages stay external: supabase/functions/api/deno.json maps them.
# Needs: backend/node_modules and the generated Prisma client (npm ci && npx prisma generate).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/backend"
node_modules/.bin/esbuild src/app.ts --bundle --platform=node --format=esm --packages=external \
  --target=es2022 --log-level=warning --outfile="$ROOT/supabase/functions/api/backend.bundle.js"
echo "Bundled backend/src → supabase/functions/api/backend.bundle.js"
