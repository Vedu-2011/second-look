import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { visitorKey, visitorNetwork } from "./visitor";
const from = (headers: Record<string, string>) => ({ headers: new Headers(headers) });
beforeEach(() => vi.stubEnv("VERCEL", "1"));
afterEach(() => vi.unstubAllEnvs());

it("believes only the header Vercel writes, never the one a visitor can", () => {
  expect(visitorKey(from({ "x-forwarded-for": "1.2.3.4" }))).toBe("unknown");
  const real = visitorKey(from({ "x-vercel-forwarded-for": "1.2.3.4" }));
  expect(visitorKey(from({ "x-vercel-forwarded-for": "1.2.3.4", "x-forwarded-for": "9.9.9.9" }))).toBe(real);
  expect(visitorKey(from({ "x-vercel-forwarded-for": "1.2.3.5" }))).not.toBe(real);
});
it("off Vercel nobody writes that header for us, so everyone shares one count", () => {
  vi.stubEnv("VERCEL", "");
  expect(visitorKey(from({ "x-vercel-forwarded-for": "1.2.3.4", "x-real-ip": "1.2.3.4" }))).toBe("unknown");
});
it("never keeps the address, and the name changes every day", () => {
  const day = Date.UTC(2026, 11, 25), a = visitorKey(from({ "x-real-ip": "1.2.3.4" }), day);
  expect(a).toMatch(/^[0-9a-f]{32}$/);
  expect(visitorKey(from({ "x-real-ip": "1.2.3.4" }), day + 86_400_000)).not.toBe(a);
});
it("one home's IPv6 addresses are one visitor", () => {
  expect(visitorNetwork("2001:db8:1:2:aaaa::1")).toBe(visitorNetwork("2001:0db8:0001:0002:ffff:1:2:3"));
  expect(visitorNetwork("2001:db8:1:3::1")).not.toBe(visitorNetwork("2001:db8:1:2::1"));
  expect(visitorNetwork("::ffff:1.2.3.4")).toBe("1.2.3.4");
  for (const junk of ["", "hello", "1:2", "a".repeat(5000)]) expect(visitorNetwork(junk)).toBe("unknown");
});
