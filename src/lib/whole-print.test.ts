// "Check one pill" and the typed form look at one pill only, with both sides at hand. Half of its print is not a match:
// a maker's "93" or a shared "44" is on many medicines. FDA records are real, readings are made up.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DrugGroup } from "@/lib/fda/rxnav";
import type { Product } from "@/lib/fda/types";
import type { PillReading } from "@/lib/verdict-engine";

const fda = vi.hoisted(() => ({ product: null as unknown, group: null as unknown }));
vi.mock("@/lib/redis", () => ({ getRedis: () => null, key: (v: string) => "sl:" + v }));
vi.mock("@/lib/fda/dailymed", () => ({ labelMeta: vi.fn(async () => null) }));
vi.mock("@/lib/fda/rxnav", async (original) => ({
  ...(await original<typeof import("@/lib/fda/rxnav")>()),
  lookupNdc: async () => ({ product: fda.product, ambiguous: false }),
  drugGroup: async () => fda.group,
  approximateTerm: async () => (fda.group as DrugGroup).generic,
}));
const { runCheck } = await import("./check-service");
const real = (await import("@/lib/fda/__fixtures__/real-demo.json")).default as unknown as { products: Record<string, Product | null>; groups: Record<string, DrugGroup> };
const amoxicillin = Object.values(real.products).find((p) => p?.imprintRaw === "93;2263")!;
const group = Object.values(real.groups).find((g) => g.products.some((p) => p.productCode === amoxicillin.productCode))!;
const LABEL = { ndc: "0093-2263-01", drugName: "Amoxicillin", strength: "500 mg", form: "tablet" };
const reads = (sides: string[], extra: Partial<PillReading> = {}): PillReading => ({ imprintSides: sides, imprintConfidence: 0.95, colors: ["white"], colorConfidence: 0.9, shape: "oval", shapeConfidence: 0.9, ...extra });
beforeEach(() => { fda.product = amoxicillin; fda.group = group; });

describe("one pill, checked by itself", () => {
  it("matches when the whole print was read", async () => {
    expect((await runCheck(LABEL, reads(["93", "2263"]))).verdict).toBe("MATCH");
  });
  it.each([[["93"], undefined], [["2263"], undefined], [["93"], 2]])("can't tell from %j alone (photos: %s)", async (sides, viewCount) => {
    const result = await runCheck(LABEL, reads(sides, viewCount ? { viewCount } : {}));
    expect(result).toMatchObject({ verdict: "UNSURE", matchedProduct: null, matchingListings: null });
    expect(result.features.find((f) => f.name === "Imprint")?.result).toBe("unsure");
    expect(result.evidence.some((e) => e.role === "matched")).toBe(false);
    expect(result.reasons.join(" ")).toMatch(/lists more print/);
    expect(result.reasons.join(" ")).not.toMatch(/\bmatch/i);
  });
  it.each([["G/1.2", ["G", "1.2"]], ["G 1.2 in one line", ["G 1.2"]]])("can't tell when the pill has a point that the record doesn't: %s", async (_name, sides) => {
    fda.product = { ...amoxicillin, imprintRaw: "G;12", imprintTokens: ["G", "12"] };
    expect((await runCheck(LABEL, reads(["G", "12"]))).verdict).toBe("MATCH");
    const result = await runCheck(LABEL, reads(sides));
    expect(result).toMatchObject({ verdict: "UNSURE", matchedProduct: null });
    expect(result.reasons[0]).toMatch(/point in the number/);
  });
  it("can't tell another maker's version from half of its print either", async () => {
    fda.product = { ...amoxicillin, productCode: "other", imprintRaw: "XYZ;999", imprintTokens: ["XYZ", "999"] };
    expect((await runCheck(LABEL, reads(["93", "2263"]))).verdict).toBe("SAME_MEDICINE_DIFFERENT_MAKER");
    expect((await runCheck(LABEL, reads(["2263"]))).verdict).toBe("UNSURE");
  });
  it("the same print on both sides counts once both sides were seen", async () => {
    fda.product = { ...amoxicillin, imprintRaw: "L484;L484", imprintTokens: ["L484", "L484"] };
    expect((await runCheck(LABEL, reads(["L484"]))).verdict).toBe("UNSURE");
    expect((await runCheck(LABEL, reads(["L484"], { viewCount: 2 }))).verdict).toBe("MATCH");
  });
  it.each([["93;2263", ["93", "ZZ63"]], ["GG;961;500", ["GG", "96I", "SOO"]], ["132", ["L32"]], ["850", ["B50"]]])("can't tell from a print that only looks like it: record %s, pill %j", async (raw, sides) => {
    fda.product = { ...amoxicillin, imprintRaw: raw, imprintTokens: raw.split(";") };
    fda.group = { ...group, products: [fda.product as Product] };
    expect((await runCheck(LABEL, reads(raw.split(";")))).verdict).toBe("MATCH");
    const result = await runCheck(LABEL, reads(sides));
    expect(["UNSURE", "MISMATCH"]).toContain(result.verdict);
    expect(result.matchedProduct).toBeNull();
    if (result.verdict === "UNSURE") expect(result.reasons.join(" ")).toMatch(/look alike|too few|short|clear/i);
  });
  it.each([[".12"], ["1,2"], ["1/2"], ["12½"], ["½ 12"], ["1½2"], ["1-2"], ["1·2"], ["1:2"], ["1 .2"], ["12 é"], ["12Ω"], ["12 中"]])("can't tell from %s when the record says 12", async (typed) => {
    fda.product = { ...amoxicillin, imprintRaw: "G;12", imprintTokens: ["G", "12"] };
    expect(["MATCH", "SAME_MEDICINE_DIFFERENT_MAKER"]).not.toContain((await runCheck(LABEL, reads(["G", typed]))).verdict);
    expect((await runCheck(LABEL, reads(["G/12"]))).verdict).toBe("MATCH");
  });
  it("can't tell when the label's name and its NDC are two medicines", async () => {
    const result = await runCheck({ ...LABEL, drugName: "Metformin", strength: "1000 mg" }, reads(["93", "2263"]));
    expect(result).toMatchObject({ verdict: "UNSURE", matchedProduct: null, matchingListings: null });
    expect(result.reasons[0]).toMatch(/don't agree/);
  });
  it("leaves a mismatch alone", async () => {
    expect((await runCheck(LABEL, reads(["G", "12"]))).verdict).toBe("MISMATCH");
  });
});
