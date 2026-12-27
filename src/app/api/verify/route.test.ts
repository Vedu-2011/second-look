// Typed checks and the record lookup: free of AI, but every one asks the public FDA and NIH services.
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/redis", () => ({ getRedis: () => null, key: (s: string) => `sl:${s}` }));
const { runCheck, approximateTerm } = vi.hoisted(() => ({ runCheck: vi.fn(async (): Promise<unknown> => ({ verdict: "UNSURE" })), approximateTerm: vi.fn(async () => null) }));
vi.mock("@/lib/check-service", () => ({ runCheck }));
vi.mock("@/lib/fda/rxnav", async (original) => ({ ...(await original<typeof import("@/lib/fda/rxnav")>()), approximateTerm }));
const { POST } = await import("./route");
const { GET } = await import("../lookup/route");
const { clearRateLimitForTests } = await import("@/lib/rate-limit");
const typed = { label: { drugName: "Metformin" }, pill: { imprintSides: ["G 12"], imprintConfidence: 1, colors: ["white"], colorConfidence: 1, shape: "oval", shapeConfidence: 1 } };
const post = (body: unknown, headers = {}) => POST(new Request("http://localhost/api/verify", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } }));
const lookup = (q: string) => GET(new NextRequest(`http://localhost/api/lookup?q=${q}`));
beforeEach(() => { clearRateLimitForTests(); runCheck.mockClear(); approximateTerm.mockClear(); });

it("ten a minute, counted across both, then a plain message and no more requests to the FDA", async () => {
  for (let i = 0; i < 5; i++) { expect((await post(typed)).status).toBe(200); expect((await lookup("metformin")).status).toBe(404); }
  const refused = await post(typed);
  expect(refused.status).toBe(429); expect((await refused.json()).error).toMatch(/wait a minute/);
  expect((await lookup("metformin")).status).toBe(429);
  expect(runCheck).toHaveBeenCalledTimes(5); expect(approximateTerm).toHaveBeenCalledTimes(5);
});
it("refuses oversized and other sites' requests before any work", async () => {
  expect((await post({ ...typed, extra: "a".repeat(9000) })).status).toBe(413);
  expect((await post(typed, { "sec-fetch-site": "cross-site" })).status).toBe(403);
  expect((await post(typed, { "content-type": "text/plain" })).status).toBe(400);
  expect((await lookup("a".repeat(121))).status).toBe(400);
  expect(runCheck).not.toHaveBeenCalled(); expect(approximateTerm).not.toHaveBeenCalled();
});

// A break-in round typed only a print and was told "matches". Typed pills now need the same proof as photographed ones.
describe("a typed pill is fine only with full proof", () => {
  const product = { imprintRaw: "G;12", colors: ["white"], colorCodes: ["C48325"], shapeCode: "C48345", genericName: "Metformin", drugName: "Metformin" };
  const verdict = async (pill: Record<string, unknown> = {}) => {
    const sent = { ...typed.pill, imprintSides: ["G", "12"], ...pill };
    runCheck.mockResolvedValueOnce({ verdict: "MATCH", matchedProduct: product, matchingListings: null, features: [], evidence: [], reasons: ["It matches."], label: typed.label, pill: sent });
    const response = await post({ ...typed, pill: sent });
    return await response.json() as { verdict: string; matchedProduct: unknown; reasons: string[] };
  };
  it("print, color and shape all fit: fine", async () => { expect((await verdict()).verdict).toBe("MATCH"); });
  it.each([["no color", { colors: [], colorConfidence: 0 }], ["no shape", { shape: "", shapeConfidence: 0 }]])("%s: it asks for it", async (_name, pill) => {
    const result = await verdict(pill);
    expect(result).toMatchObject({ verdict: "UNSURE", matchedProduct: null }); expect(result.reasons[0]).toMatch(/color and shape too/);
  });
  it.each([
    ["another color, however unsure", { colors: ["blue"], colorConfidence: 0.1 }], ["another shape, however unsure", { shape: "round", shapeConfidence: 0.1 }],
    ["a color nobody was sure of", { colorConfidence: 0.2 }], ["a color that isn't one", { colors: ["pretty"] }], ["\"not\" before the color", { colors: ["not white"] }], ["\"not\" before the shape", { shape: "not oval" }],
    ["more print than the record has", { imprintSides: ["G", "12", "TEVA"] }], ["the pieces cut in another place", { imprintSides: ["G1", "2"] }],
    ["another medicine's name", { guess: { drugName: "Warfarin", strength: "5 mg" } }],
  ])("%s: can't tell", async (_name, pill) => { expect((await verdict(pill)).verdict).toBe("UNSURE"); });
});
