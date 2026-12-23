// MedNexus API on Supabase (MASTER-BUILD-PLAN P1).
//
// Runs the existing Express + Prisma backend (backend/src, bundled) unchanged, so every route,
// rule and response the mobile app relies on stays the same; only the address changes:
//   https://<ref>.supabase.co/functions/v1/api/v1/...
//
// Configuration comes from what Supabase injects into every function, so no extra
// secrets are needed for the basics:
//   SUPABASE_DB_URL      → DATABASE_URL (Prisma connects as the database owner; the
//                          tables have RLS on with no client policies, so the public
//                          keys cannot read them directly)
//   SUPABASE_SERVICE_ROLE_KEY / SUPABASE_DB_URL → the key that signs app sessions
//
// Optional secrets (synced from GitHub secrets by the Deploy workflow): AI_SERVICE_SECRET (voice
// and chat; AI_SERVICE_URL defaults to the Render AI service), DEMO_LOGIN_PHONES / DEMO_DOCTOR_PHONES (extra test numbers, comma-separated).
import express from "express";
import process from "node:process";

// Supabase's runtime has no process id; Prisma's id generator (cuid) reads it while loading.
if (typeof process.pid !== "number") {
  try {
    Object.defineProperty(process, "pid", { value: 1, configurable: true });
  } catch {
    // Already defined and read-only: nothing to do.
  }
}

const env = (k: string) => Deno.env.get(k)?.trim() ?? "";

async function sessionSecret(): Promise<string> {
  const base = env("SUPABASE_SERVICE_ROLE_KEY") || env("SUPABASE_DB_URL");
  if (!base) throw new Error("Supabase did not provide SUPABASE_SERVICE_ROLE_KEY or SUPABASE_DB_URL");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`mednexus-session:${base}`));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Synthetic seed users (backend/prisma/seed.ts) can always sign in; real team numbers are
// added with the DEMO_LOGIN_PHONES secret so they never live in git.
const SEED_PHONES = ["+910000000000", "+919000000001", "+919000000010", "+919000000011"];
const list = (...parts: string[]) => parts.filter(Boolean).join(",");

const defaults: Record<string, string> = {
  NODE_ENV: "production",
  DATABASE_URL: env("SUPABASE_DB_URL"),
  JWT_SECRET: await sessionSecret(),
  AUTH_DEV_LOGIN: "true",
  DEMO_LOGIN_PHONES: list(SEED_PHONES.join(","), env("DEMO_LOGIN_PHONES")),
  DEMO_DOCTOR_PHONES: list("+919000000001", env("DEMO_DOCTOR_PHONES")),
  STORAGE: "db",
  REDIS_URL: "",
  RUN_WORKER: "false",
  FIREBASE_SERVICE_ACCOUNT_PATH: "",
  S3_BUCKET: "",
  // The Python AI service (Groq chat, OCR, speech) still runs on Render until P2 moves it here.
  AI_SERVICE_URL: "https://mednexus-ai-us.onrender.com",
  PUBLIC_BASE_URL: env("SUPABASE_URL") ? `${env("SUPABASE_URL")}/functions/v1/api` : "",
};
// The lists above are merged on purpose; everything else only fills in what is unset.
// Supabase's runtime does not allow Deno.env.set, so the bundle reads this object instead
// (scripts/bundle-api.sh maps process.env in backend/src to it).
const config: Record<string, string> = Deno.env.toObject();
for (const [k, v] of Object.entries(defaults)) {
  if (k.startsWith("DEMO_") || !env(k)) config[k] = v;
}
(globalThis as { __MEDNEXUS_ENV__?: Record<string, string> }).__MEDNEXUS_ENV__ = config;

// Imported after the config is set: backend/src/config/env.ts reads it on import.
// backend.bundle.js is backend/src bundled by scripts/bundle-api.sh (run before deploy and tests).
const { createApp } = await import("./backend.bundle.js");

// Supabase passes the function name as the first path segment (/api/...).
const server = express();
server.set("trust proxy", 1);
server.use("/api", createApp());
server.listen(8000);
