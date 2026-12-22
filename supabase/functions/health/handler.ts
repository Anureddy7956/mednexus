import { corsHeaders, json } from "../_shared/cors.ts";

/** Liveness check used by the keepalive workflow. Uses no secrets. */
export function handleHealth(req: Request, now: Date = new Date()): Response {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  return json({ ok: true, time: now.toISOString() });
}
