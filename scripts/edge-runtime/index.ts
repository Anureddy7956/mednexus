// Main service for running a function in Supabase's own edge runtime (Docker image
// supabase/edge-runtime), the way hosted Supabase runs it: as a restricted user worker.
// Used by CI's API smoke test; see scripts/edge-runtime-serve.sh.
const FUNCTIONS = "/home/deno/functions";
const pass = ["SUPABASE_DB_URL", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_ANON_KEY"];

Deno.serve(async (req) => {
  const name = new URL(req.url).pathname.split("/")[1];
  try {
    const worker = await EdgeRuntime.userWorkers.create({
      servicePath: `${FUNCTIONS}/${name}`,
      memoryLimitMb: 256,
      workerTimeoutMs: 150000,
      cpuTimeSoftLimitMs: 20000,
      cpuTimeHardLimitMs: 40000,
      noModuleCache: false,
      forceCreate: false,
      envVars: pass.filter((k) => Deno.env.get(k)).map((k) => [k, Deno.env.get(k)!]),
    });
    return await worker.fetch(req);
  } catch (e) {
    console.error("worker error:", e);
    return new Response(JSON.stringify({ error: "worker_error", message: String(e) }), { status: 500 });
  }
});
