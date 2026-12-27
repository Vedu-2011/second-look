// The answer to a one-pill check can get lost on its way. The page then sends the same check id again, and whatever photo
// comes with it, a red that nobody has heard yet is told. A pour of the same bottle hears it too.
import sharp from "sharp";
import { beforeEach, expect, it, vi } from "vitest";
import { SAMPLE_RESULTS } from "@/lib/sample-results";
import { decide } from "@/lib/verdict-engine";

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/redis", () => ({ getRedis: () => null, key: (v: string) => "sl:" + v }));
vi.mock("@/lib/rate-limit", () => ({ consumeCheckLimit: async () => ({ allowed: true, count: 1 }), consumePreparationLimit: async () => ({ allowed: true, count: 1 }) }));
vi.mock("@/lib/ai/readers", () => ({ readLabel: vi.fn(), readPill: vi.fn() }));
vi.mock("@/lib/ai/explain", () => ({ explain: vi.fn(async () => ({ summary: "", pharmacyScript: "" })) }));
vi.mock("@/lib/check-service", () => ({ runCheck: vi.fn() }));
vi.mock("@/lib/result-store", () => ({ saveResult: async () => "saved" }));
const { POST } = await import("./route");
const { readLabel, readPill } = await import("@/lib/ai/readers");
const { explain } = await import("@/lib/ai/explain");
const { runCheck } = await import("@/lib/check-service");
const sample = SAMPLE_RESULTS[0].result, right = { ...sample.pill, pillVisible: true, multiplePills: false };
const wrong = { ...right, imprintSides: ["TEVA", "5728"], imprintConfidence: 0.95 }, blank = { ...right, imprintSides: [], imprintConfidence: 0 };
const photo = { dataUrl: `data:image/png;base64,${(await sharp({ create: { width: 24, height: 24, channels: 3, background: "white" } }).png().toBuffer()).toString("base64")}` };
const post = (body: unknown) => POST(new Request("http://localhost/api/check", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
const last = async (response: Response) => JSON.parse((await response.text()).trim().split("\n").at(-1)!);
const first = async (checkId: string, pill: typeof right, allowFlip = true) => { vi.mocked(readPill).mockResolvedValueOnce(pill as never); return last(await post({ labelImage: photo, pillImage: photo, checkId, allowFlip })); };
beforeEach(() => {
  vi.mocked(readLabel).mockResolvedValue({ ...sample.label, isPrescriptionLabel: true } as never);
  vi.mocked(runCheck).mockImplementation(async (label, pill) => ({ ...sample, ...decide(label, pill, { labelProduct: sample.labelProduct, sameDrugProducts: [sample.labelProduct!] }), label, pill }));
});
it("a red nobody heard is told on the next try, with any photo", async () => {
  for (const next of [right, blank, { ...right, multiplePills: true }, { ...blank, pillVisible: false }]) {
    const check = crypto.randomUUID(); await first(check, wrong);
    expect((await first(check, next)).result?.verdict).toBe("MISMATCH");
  }
  expect((await first(crypto.randomUUID(), right, false)).result.verdict).toBe("MATCH");
});
it("it is noted before anything is written about it, so an error after that can't lose it", async () => {
  const check = crypto.randomUUID(); vi.mocked(explain).mockRejectedValueOnce(new Error("down"));
  expect((await first(check, wrong)).type).toBe("error");
  expect((await first(check, right)).result.verdict).toBe("MISMATCH");
});
it("the other side belongs to the same check", async () => {
  const check = crypto.randomUUID(), asked = await first(check, blank); expect(asked.type).toBe("flip");
  vi.mocked(readPill).mockResolvedValueOnce(wrong as never);
  expect((await last(await post({ continuationId: asked.continuationId, otherSideImage: photo }))).result.verdict).toBe("MISMATCH");
  expect((await first(check, right)).result.verdict).toBe("MISMATCH");
});
it("a try that is still running is waited for, and the page is told to keep the check", async () => {
  const check = crypto.randomUUID(); let end: (pill: unknown) => void = () => {};
  vi.mocked(readPill).mockReturnValueOnce(new Promise((done) => { end = done; }) as never);
  const slow = await post({ labelImage: photo, pillImage: photo, checkId: check });
  await vi.waitFor(() => expect(vi.mocked(readPill)).toHaveBeenCalled());
  expect(await first(check, right, false)).toMatchObject({ waits: true, result: { verdict: "UNSURE" } });
  end(wrong); expect((await last(slow)).result.verdict).toBe("MISMATCH");
  expect((await first(check, right)).result.verdict).toBe("MISMATCH");
});
it("letters read where no pill was seen are a doubt on that check only", async () => {
  const check = crypto.randomUUID(); expect((await first(check, { ...wrong, pillVisible: false })).type).toBe("early_exit");
  const next = await first(check, right, false); expect(next.result.verdict).toBe("UNSURE"); expect(next.waits).toBeUndefined();
});
