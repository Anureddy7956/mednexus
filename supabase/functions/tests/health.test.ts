import { assertEquals } from "jsr:@std/assert@1";
import { handleHealth } from "../health/handler.ts";

Deno.test("health returns ok and the time", async () => {
  const now = new Date("2026-12-22T10:00:00Z");
  const res = handleHealth(new Request("http://localhost/health"), now);
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { ok: true, time: "2026-12-22T10:00:00.000Z" });
  assertEquals(res.headers.get("Access-Control-Allow-Origin"), "*");
});

Deno.test("health answers CORS preflight", () => {
  const res = handleHealth(new Request("http://localhost/health", { method: "OPTIONS" }));
  assertEquals(res.status, 200);
});
