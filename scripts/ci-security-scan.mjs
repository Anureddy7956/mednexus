#!/usr/bin/env node
// CI secret scan (idea from FLOVA's scripts/ci-security-scan.mjs).
// Fails if a real .env file is tracked, or if a tracked file contains something that looks like a
// secret: Groq keys, private keys, Supabase secret keys, AWS keys, or a JWT whose role is service_role.
// Prints only file:line and the kind of secret, never the secret itself.
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);

const problems = [];

for (const f of files) {
  const base = f.split("/").pop();
  if (/^\.env(\..+)?$/.test(base) && base !== ".env.example") problems.push(`${f}: tracked .env file`);
}

const PATTERNS = [
  ["Groq API key", /gsk_[A-Za-z0-9]{20,}/],
  ["private key", /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/],
  ["Supabase secret key", /sb_secret_[A-Za-z0-9_-]{20,}/],
  ["AWS access key", /AKIA[0-9A-Z]{16}/],
  ["GitHub token", /gh[pousr]_[A-Za-z0-9]{30,}/],
  ["Expo token", /\bexpo_[A-Za-z0-9]{30,}/],
];
const JWT = /eyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g;
const SKIP_EXT = /\.(png|jpe?g|gif|webp|ico|pdf|ttf|otf|woff2?|mp3|wav|m4a|zip|jar|keystore|apk|aab)$/i;
const SKIP_PATH = /(^|\/)(package-lock\.json|node_modules\/)/;

function jwtRole(payloadB64) {
  try {
    const json = Buffer.from(payloadB64.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    return JSON.parse(json).role ?? null;
  } catch {
    return null;
  }
}

for (const f of files) {
  if (SKIP_EXT.test(f) || SKIP_PATH.test(f) || f === "scripts/ci-security-scan.mjs") continue;
  let text;
  try {
    if (statSync(f).size > 2_000_000) continue;
    text = readFileSync(f, "utf8");
  } catch {
    continue;
  }
  if (text.includes("\0")) continue; // binary
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    for (const [kind, re] of PATTERNS) if (re.test(line)) problems.push(`${f}:${i + 1}: ${kind}`);
    for (const m of line.matchAll(JWT)) if (jwtRole(m[1]) === "service_role") problems.push(`${f}:${i + 1}: service_role JWT`);
  });
}

if (problems.length) {
  console.error("Secret scan failed:\n" + problems.map((p) => "  - " + p).join("\n"));
  process.exit(1);
}
console.log(`Secret scan passed (${files.length} tracked files).`);
