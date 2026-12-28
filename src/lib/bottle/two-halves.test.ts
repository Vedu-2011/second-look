// A print that was only seen in parts, in two photos, proves nothing about one pill: two pills that trade places look
// just like two pills that were turned where they lay. Readings are made up; the FDA records are real.
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import type { AiFlags, AiPhotoReading } from "@/lib/ai/schemas";
import type { DrugGroup } from "@/lib/fda/rxnav";
import type { Product } from "@/lib/fda/types";
import type { PillReading } from "@/lib/verdict-engine";
import recorded from "./__fixtures__/real-readings.json";
import { segmentBottle } from "./segment";
import { layout } from "./test-scenes";
import type { BottleResult } from "./types";

const fda = vi.hoisted(() => ({ product: null as unknown, group: null as unknown }));
vi.mock("@/lib/redis", () => ({ getRedis: () => null, key: (v: string) => "sl:" + v }));
vi.mock("@/lib/fda/dailymed", () => ({ labelMeta: vi.fn(async () => null) }));
vi.mock("@/lib/fda/rxnav", async (original) => ({
  ...(await original<typeof import("@/lib/fda/rxnav")>()),
  lookupNdc: async () => ({ product: fda.product, ambiguous: false }), drugGroup: async () => fda.group,
  approximateTerm: async () => (fda.group as DrugGroup).generic,
}));
const { runBottleCheck, runBottleFollowUp } = await import("./check-bottle");
const real = (await import("@/lib/fda/__fixtures__/real-demo.json")).default as unknown as { products: Record<string, Product | null>; groups: Record<string, DrugGroup> };
const bottle = (ndc: string) => { const product = real.products[ndc]!; fda.product = product; fda.group = Object.values(real.groups).find((g) => g.products.some((p) => p.productCode === product.productCode)); };
const METFORMIN = { ndc: "70010-065-01", drugName: "Metformin", strength: "1000 mg", form: "tablet" }, AMOXICILLIN = { ndc: "0093-2263-01", drugName: "Amoxicillin", strength: "500 mg", form: "tablet" };
const says = (...imprintSides: string[]): PillReading => ({ ...structuredClone(recorded.g12 as PillReading), imprintSides, imprintConfidence: 0.95 });
const WHOLE = says("G", "12"), G = says("G"), TWELVE = says("12"), ELEVEN = says("11");
const SPOTS = Array.from({ length: 6 }, (_, i) => ({ cx: 160 + (i % 3) * 330, cy: 300 + Math.floor(i / 3) * 360 }));

/** One photo of up to six pills, all in the same places every time: from a photo alone nobody can tell a turned pill from a swapped one. */
async function snap(label: typeof METFORMIN, sees: readonly PillReading[], previous?: BottleResult, answer: "matches" | "cant_tell" = "matches"): Promise<BottleResult> {
  const spots = SPOTS.slice(0, sees.length), image = await layout(spots.map((s) => ({ ...s, rx: 60, ry: 33 })), { gradient: true }), { width = 1, height = 1 } = await sharp(image).metadata();
  const prepared = await segmentBottle(image);
  const whose = new Map(prepared.crops.map((crop, i) => { const b = prepared.boxes[i], far = spots.map((s) => Math.hypot(s.cx - (b.x + b.width / 2) * width, s.cy - (b.y + b.height / 2) * height)); return [crop.toString("base64"), far.indexOf(Math.min(...far))] as const; }));
  const at = (i: number) => ({ x: spots[i].cx / width, y: spots[i].cy / height });
  const deps = { label, checkAnyway: true, prepared,
    readPill: async (crop: { base64: string }): Promise<PillReading> => { const i = whose.get(crop.base64); if (i === undefined) throw new Error("The extra look failed"); return structuredClone(sees[i]); },
    readPhoto: async (): Promise<AiPhotoReading> => ({ pills: sees.map((r, i) => ({ ...at(i), imprintSides: r.imprintSides, imprintConfidence: r.imprintConfidence, colors: r.colors as AiPhotoReading["pills"][number]["colors"], colorConfidence: r.colorConfidence, shape: r.shape ?? "", shapeConfidence: r.shapeConfidence })) }),
    readFlags: async (): Promise<AiFlags> => ({ pills: sees.map((_, i) => ({ ...at(i), print: "", answer })) }) };
  const result = previous ? await runBottleFollowUp(previous, image, async () => {}, () => {}, deps) : await runBottleCheck({ mediaType: "image/jpeg", base64: "" }, image, async () => {}, () => {}, deps);
  if (!result) throw new Error("No result");
  return result;
}
const FINE = ["MATCH", "LOOKS_RIGHT"];

describe("a print seen in parts, in two photos", () => {
  it("two pills that show each other's half are not fine: they may have traded places", async () => {
    bottle("70010-065");
    const first = await snap(METFORMIN, [WHOLE, WHOLE, TWELVE, G]);
    expect(first.decision).toMatchObject({ verdict: "UNSURE", asks: [3, 4] });
    const second = await snap(METFORMIN, [WHOLE, WHOLE, G, TWELVE], first);
    expect(second.decision.verdict).toBe("UNSURE");
    expect(second.pills.filter((p) => p.halves).map((p) => p.number)).toEqual([3, 4]);
    expect(second.decision.title).toContain("Pills 3 and 4 need a check of their own");
    expect(second.decision.instruction).toContain("Check one pill"); expect(second.decision.asks).toEqual([]);
    // Turning them once more is still two halves.
    expect(FINE).not.toContain((await snap(METFORMIN, [WHOLE, WHOLE, TWELVE, G], second)).decision.verdict);
  });
  it("one pill that shows the other half isn't fine either: it may be another pill", async () => {
    bottle("70010-065");
    const second = await snap(METFORMIN, [WHOLE, WHOLE, WHOLE, TWELVE], await snap(METFORMIN, [WHOLE, WHOLE, WHOLE, G]));
    expect(second.decision.verdict).toBe("UNSURE"); expect(second.decision.title).toContain("Pill 4 needs a check of its own");
  });
  it("the two photos together still turn a pill red", async () => {
    bottle("70010-065");
    expect((await snap(METFORMIN, [WHOLE, WHOLE, WHOLE, ELEVEN], await snap(METFORMIN, [WHOLE, WHOLE, WHOLE, G]), "cant_tell")).decision).toMatchObject({ verdict: "MISMATCH", flagged: [4] });
  });
  it("one photo that shows the whole print is still enough, one side with a long number isn't", async () => {
    bottle("70010-065");
    expect((await snap(METFORMIN, [WHOLE, WHOLE, WHOLE, WHOLE], await snap(METFORMIN, [WHOLE, WHOLE, WHOLE, G]))).decision.verdict).toBe("MATCH");
    bottle("0093-2263"); const both = says("93", "2263");
    expect((await snap(AMOXICILLIN, [both, both, both, says("2263")], await snap(AMOXICILLIN, [both, both, both, says("93")]))).decision.verdict).toBe("UNSURE");
  });
  it("a pill that shows only the number half of the print is not fine, and the answer says where both sides can be shown", async () => {
    bottle("0093-2263"); const both = says("93", "2263"), number = says("2263");
    const one = await snap(AMOXICILLIN, [both, both, both, number]);
    expect(FINE).not.toContain(one.decision.verdict); expect(one.pills[3].result.verdict).toBe("UNSURE");
    expect(one.pills[3].result.reasons[0]).toContain("Check one pill"); expect(one.decision.asks).toEqual([4]);
    // Pouring many of them out again would only show one side again.
    const all = await snap(AMOXICILLIN, Array.from({ length: 6 }, () => number));
    expect(all.decision.verdict).toBe("UNSURE"); expect(all.decision.next).toBeUndefined();
    expect(all.decision.instruction).toContain("Check one pill"); expect(all.decision.instruction).not.toContain("pour them out again");
  });
});
