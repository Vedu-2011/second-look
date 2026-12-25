// Phase 11g: the browser's failure note logs only safe fields, and at most 10 a minute per IP.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@/lib/redis", () => ({ getRedis: () => null, key: (v: string) => "sl:" + v }));
const { POST } = await import("./route");
const { clearNotesForTests } = await import("@/lib/rate-limit");
const note = (body: unknown, ip = "1.2.3.4") => new Request("http://localhost/api/client-error", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "x-vercel-forwarded-for": ip, "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1) Safari" } });
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => { vi.stubEnv("VERCEL", "1"); clearNotesForTests(); warn = vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => vi.unstubAllEnvs());

it("logs the kind of failure, never a photo or anything else it was sent", async () => {
  expect((await POST(note({ why: "network", kind: "ours", name: "TypeError", message: "Load failed", attempt: 1, bytes: 3412004.4, photo: "data:image/jpeg;base64,AAAA", label: "Jane" }))).status).toBe(204);
  const logged = String(warn.mock.calls[0][1]);
  expect(JSON.parse(logged)).toEqual({ why: "network", kind: "ours", name: "TypeError", attempt: 1, bytes: 3412004, followUp: false, device: "ios" });
  expect(logged).not.toContain("base64"); expect(logged).not.toContain("Jane"); expect(logged).not.toContain("Load failed"); expect(logged).not.toContain("26_1");
});
it("a stranger can't write their own words in our logs", async () => {
  await POST(note({ why: "FAKE: admin logged in", kind: "x\ny", name: "Jane Doe 555-0100", message: "hello", status: "200", attempt: 1e300, bytes: -5, online: "yes" }));
  expect(JSON.parse(String(warn.mock.calls[0][1]))).toEqual({ attempt: 1e9, bytes: 0, followUp: false, device: "ios" });
});
it("changing the forwarded address by hand doesn't make a new visitor", async () => {
  for (let i = 0; i < 14; i++) { const r = note({ why: "network" }); r.headers.set("x-forwarded-for", `9.9.9.${i}`); await POST(r); }
  expect(warn).toHaveBeenCalledTimes(10);
});
it("everyone together is limited too, so many addresses can't fill the logs", async () => {
  for (let i = 0; i < 80; i++) await POST(note({ why: "network" }, `7.7.${i}.1`));
  expect(warn).toHaveBeenCalledTimes(60);
});
it("garbage is fine, and more than 10 a minute from one IP aren't logged", async () => {
  expect((await POST(note("not json"))).status).toBe(204);
  for (let i = 0; i < 14; i++) await POST(note({ why: "network" }));
  expect(warn).toHaveBeenCalledTimes(10);
  await POST(note({ why: "network" }, "5.6.7.8"));
  expect(warn).toHaveBeenCalledTimes(11);
});
it("a big body is never read past 2 KB or logged, even without a Content-Length", async () => {
  const big = new ReadableStream<Uint8Array>({ start(c) { for (let i = 0; i < 50; i++) c.enqueue(new Uint8Array(1000).fill(65)); c.close(); } });
  const request = new Request("http://localhost/api/client-error", { method: "POST", body: big, duplex: "half" } as RequestInit);
  expect((await POST(request)).status).toBe(204);
  expect(warn).not.toHaveBeenCalled();
});
