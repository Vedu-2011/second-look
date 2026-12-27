// The answer to a one-pill check can get lost on its way. The page then sends the same check id again, and whatever photo
// comes with it, a red that nobody has heard yet is told. A pour of the same bottle hears it too.
import sharp from "sharp";
import { beforeEach, expect, it, vi } from "vitest";
import { SAMPLE_RESULTS } from "@/lib/sample-results";
import { decide } from "@/lib/verdict-engine";

vi.mock("next/server", () => ({ connection: async () => {}, after: () => {} }));
vi.mock("@/lib/redis", () => ({ getRedis: () => null, key: (v: string) => "sl:" + v }));
vi.mock("@/lib/rate-limit", () => ({ consumeCheckLimit: async () => ({ allowed: true, count: 1 }), consumePreparationLimit: async () => ({ allowed: true, count: 1 }) }));
vi.mock("@/lib/ai/readers", () => ({ readLabel: vi.fn(), readPill: vi.fn() }));
vi.mock("@/lib/ai/explain", () => ({ explain: vi.fn(async () => ({ summary: "", pharmacyScript: "" })) }));
vi.mock("@/lib/check-service", () => ({ runCheck: vi.fn(), resolveLabelData: async () => ({ data: { labelProduct: null, sameDrugProducts: [] } }) }));
vi.mock("@/lib/result-store", () => ({ saveResult: async () => "saved" }));
const { POST } = await import("./route");
const { readLabel, readPill } = await import("@/lib/ai/readers");
const { explain } = await import("@/lib/ai/explain");
const { runCheck } = await import("@/lib/check-service");
const { onePillLeft } = await import("@/lib/flip-tries");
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

// Nobody listens any more when the phone's connection drops, but the check still runs to its end.
const hangUp = async (body: object, pill: typeof right) => {
  let end: (read: unknown) => void = () => {}; const before = vi.mocked(readPill).mock.calls.length;
  vi.mocked(readPill).mockReturnValueOnce(new Promise((done) => { end = done; }) as never);
  const response = await post(body); await vi.waitFor(() => expect(vi.mocked(readPill).mock.calls.length).toBe(before + 1));
  await response.body!.cancel(); end(pill); await new Promise((next) => setTimeout(next, 30));
};
it("a wrong pill read after the connection was lost is told on the next try, and to a pour", async () => {
  const check = crypto.randomUUID(); await hangUp({ labelImage: photo, pillImage: photo, checkId: check }, wrong);
  expect(await onePillLeft(check)).toMatchObject({ red: true, running: false });
  expect((await first(check, right, false)).result.verdict).toBe("MISMATCH");
});
it("so is one on the other side", async () => {
  const check = crypto.randomUUID(), asked = await first(check, blank);
  await hangUp({ continuationId: asked.continuationId, otherSideImage: photo }, wrong);
  expect((await last(await post({ continuationId: asked.continuationId, skipFlip: true }))).result.verdict).toBe("MISMATCH");
});
it("a pill that was read while the label or the FDA list failed is judged by the next try", async () => {
  const check = crypto.randomUUID(); vi.mocked(readLabel).mockRejectedValueOnce(new Error("down"));
  expect((await first(check, wrong)).type).toBe("error");
  expect((await onePillLeft(check)).looks).toMatchObject([{ imprintSides: ["TEVA", "5728"] }]);
  expect((await first(check, right, false)).result.verdict).toBe("MISMATCH");
  const other = crypto.randomUUID(); vi.mocked(runCheck).mockRejectedValueOnce(new Error("FDA down"));
  await first(other, wrong); expect((await first(other, right, false)).result.verdict).toBe("MISMATCH");
  const fine = crypto.randomUUID(); vi.mocked(readLabel).mockRejectedValueOnce(new Error("down"));
  await first(fine, right); expect((await first(fine, right, false)).result.verdict).toBe("MATCH");
});
it("a can't tell doesn't end the check while another try is still running", async () => {
  const check = crypto.randomUUID(); let end: (pill: unknown) => void = () => {}; const before = vi.mocked(readPill).mock.calls.length;
  vi.mocked(readPill).mockReturnValueOnce(new Promise((done) => { end = done; }) as never);
  const slow = await post({ labelImage: photo, pillImage: photo, checkId: check });
  await vi.waitFor(() => expect(vi.mocked(readPill).mock.calls.length).toBe(before + 1));
  expect(await first(check, blank, false)).toMatchObject({ waits: true, result: { verdict: "UNSURE" } });
  end(wrong); await slow.text(); expect((await first(check, right, false)).result.verdict).toBe("MISMATCH");
});
it("half of the print on the first side is a question, not a doubt that stays", async () => {
  const [half] = sample.labelProduct!.imprintRaw.split(";"), check = crypto.randomUUID();
  const asked = await first(check, { ...right, imprintSides: [half] }); expect(asked.type).toBe("flip");
  vi.mocked(readPill).mockResolvedValueOnce(right as never);
  expect((await last(await post({ continuationId: asked.continuationId, otherSideImage: photo }))).result.verdict).toBe("MATCH");
});
const nothingListed = async (label: unknown, pill: unknown) => ({ ...sample, ...decide(label as never, pill as never, { labelProduct: null, sameDrugProducts: [] }), label, pill }) as never;
it("a label the FDA doesn't list can't clear a print: the next label is asked", async () => {
  for (const lostFirst of [true, false]) {
    const check = crypto.randomUUID();
    if (lostFirst) { vi.mocked(readLabel).mockRejectedValueOnce(new Error("down")); expect((await first(check, wrong)).type).toBe("error"); }
    vi.mocked(runCheck).mockImplementation(nothingListed);
    expect(await first(check, lostFirst ? right : wrong, false)).toMatchObject({ waits: true, result: { verdict: "UNSURE" } });
    vi.mocked(runCheck).mockImplementation(async (label, pill) => ({ ...sample, ...decide(label, pill, { labelProduct: sample.labelProduct, sameDrugProducts: [sample.labelProduct!] }), label, pill }));
    expect((await first(check, right)).result?.verdict).toBe("MISMATCH");
  }
  // The right pill is none the worse for it.
  const check = crypto.randomUUID(); vi.mocked(runCheck).mockImplementationOnce(nothingListed).mockImplementationOnce(nothingListed);
  expect((await first(check, right, false)).waits).toBe(true);
  expect((await first(check, right, false)).result.verdict).toBe("MATCH");
});
it("a label that is asked for again judges no photo", async () => {
  const check = crypto.randomUUID(), box = { ...sample.label, drugName: "Advil", ndc: null, isPrescriptionLabel: false };
  const other = { ...sample.labelProduct!, imprintRaw: "ADVIL" };
  vi.mocked(readLabel).mockResolvedValueOnce({ ...sample.label, drugName: null, ndc: null } as never); expect((await first(check, right)).type).toBe("early_exit");
  vi.mocked(readLabel).mockResolvedValueOnce(box as never);
  vi.mocked(runCheck).mockImplementation(async (label, pill) => { const product = label.drugName === "Advil" ? other : sample.labelProduct!; return { ...sample, ...decide(label, pill, { labelProduct: product, sameDrugProducts: [product] }), label, pill }; });
  expect(await first(check, right)).toMatchObject({ type: "early_exit", kind: "label" });
  expect((await first(check, right, false)).result.verdict).toBe("MATCH");
});
it("a faint wrong print that nobody heard about leaves a doubt", async () => {
  for (const seen of [{ ...wrong, imprintConfidence: 0.6 }, { ...wrong, imprintConfidence: 0.6, multiplePills: true }]) {
    const check = crypto.randomUUID(); await first(check, seen);
    expect((await first(check, right, false)).result.verdict).toBe("UNSURE");
  }
  const check = crypto.randomUUID(); await first(check, { ...right, imprintConfidence: 0.6 });
  expect((await first(check, right, false)).result.verdict).toBe("MATCH");
});
