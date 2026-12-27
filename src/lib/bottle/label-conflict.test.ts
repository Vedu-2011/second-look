// A label whose words and NDC number name two medicines may never end as a match: not for a whole bottle, not in a second
// photo of it, and not for one pill or a typed check. The readings are made up; the FDA records are real recorded ones.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DrugGroup } from "@/lib/fda/rxnav";
import type { Product } from "@/lib/fda/types";
import type { LabelReading, PillReading } from "@/lib/verdict-engine";
import { layout } from "./test-scenes";
import type { BottleResult } from "./types";
import { agrees, sees } from "./test-witness";

const fda = vi.hoisted(() => ({ product: null as unknown, group: null as unknown }));
vi.mock("@/lib/redis", () => ({ getRedis: () => null, key: (v: string) => "sl:" + v }));
vi.mock("@/lib/fda/dailymed", () => ({ labelMeta: vi.fn(async () => null) }));
vi.mock("@/lib/fda/rxnav", async (original) => ({
  ...(await original<typeof import("@/lib/fda/rxnav")>()),
  lookupNdc: async () => ({ product: fda.product, ambiguous: false }),
  drugGroup: async () => fda.group,
  approximateTerm: async () => (fda.group as DrugGroup).generic,
}));
const { runBottleCheck, runBottleFollowUp } = await import("./check-bottle");
const { runCheck } = await import("@/lib/check-service");
const real = (await import("@/lib/fda/__fixtures__/real-demo.json")).default as unknown as { products: Record<string, Product | null>; groups: Record<string, DrugGroup> };
const metformin = real.products["70010-065"]!;

const PILLS = 6;
const GOOD: LabelReading = { ndc: "70010-065-01", drugName: "Metformin", strength: "1000 mg", form: "tablet", confidence: { drugName: 0.95, strength: 0.95, ndc: 0.95, form: 0.95 } };
const CONFLICTS: [string, Partial<LabelReading>][] = [
  ["another medicine", { drugName: "Amoxicillin", strength: "500 mg" }],
  ["another strength", { strength: "500 mg" }],
  ["another strength, hardly read", { strength: "500 mg", confidence: { ...GOOD.confidence!, strength: 0.4 } }],
  ["a bare number in the name", { drugName: "Metformin 500", strength: undefined }],
  ["the slow kind", { drugName: "Metformin ER" }],
  ["an NDC hardly read, and no name", { drugName: undefined, strength: undefined, confidence: { ...GOOD.confidence!, ndc: 0.2 } }],
];
const G12: PillReading = { imprintSides: ["G", "12"], imprintConfidence: 0.95, colors: ["white"], colorConfidence: 0.9, shape: "oval", shapeConfidence: 0.9, pillVisible: true, multiplePills: false };
const WRONG: PillReading = { ...G12, imprintSides: ["TYLENOL", "500"] };

const photo = layout(Array.from({ length: PILLS }, (_, i) => ({ cx: 160 + (i % 3) * 330, cy: 300 + Math.floor(i / 3) * 360, rx: 60, ry: 33 })), { gradient: true });
async function bottle(label: LabelReading, reading = G12, previous?: BottleResult): Promise<BottleResult> {
  const dependencies = { label, checkAnyway: true, readPill: async () => structuredClone(reading), readPhoto: sees(reading), readFlags: agrees }, image = await photo;
  const result = previous ? await runBottleFollowUp(previous, image, async () => {}, () => {}, dependencies)
    : await runBottleCheck({ mediaType: "image/jpeg", base64: "" }, image, async () => {}, () => {}, dependencies);
  if (!result) throw new Error("No result");
  return result;
}
beforeEach(() => {
  fda.product = metformin;
  fda.group = Object.values(real.groups).find((g) => g.products.some((p) => p.productCode === metformin.productCode))!;
});

it("the made-up bottle and pill do match when the label agrees with itself", async () => {
  expect((await bottle(GOOD)).decision.verdict).toBe("MATCH");
  expect((await runCheck(GOOD, G12)).verdict).toBe("MATCH");
});
describe.each(CONFLICTS)("the label says %s", (_name, words) => {
  const label = { ...GOOD, ...words };
  it("no pill in the bottle matches, in the first photo or the next", async () => {
    const first = await bottle(label), later = await bottle(label, G12, first);
    for (const result of [first, later]) {
      expect(result.pills.map((p) => p.result.verdict)).toEqual(Array(PILLS).fill("UNSURE"));
      expect(result.decision).toMatchObject({ verdict: "UNSURE", title: "We can't be sure what your label says." });
    }
  });
  it("one pill doesn't match, and the answer says why", async () => {
    const result = await runCheck(label, G12);
    expect(result).toMatchObject({ verdict: "UNSURE", matchedProduct: null, matchingListings: null });
    expect(result.reasons[0]).toMatch(/label/);
  });
});
it("a red pill stays red", async () => {
  expect((await bottle({ ...GOOD, drugName: "Amoxicillin" }, WRONG)).decision.verdict).toBe("MISMATCH");
  expect((await runCheck({ ...GOOD, drugName: "Amoxicillin" }, WRONG)).verdict).toBe("MISMATCH");
});
