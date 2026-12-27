// The whole-photo look inside a real check: drawn photos, real segmentation, the real engine. No paid calls.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ImageInput } from "@/lib/ai/client";
import type { AiPhotoReading } from "@/lib/ai/schemas";
import type { PillReading } from "@/lib/verdict-engine";
import recorded from "./__fixtures__/real-readings.json";
import { layout } from "./test-scenes";
import { agrees } from "./test-witness";

vi.mock("@/lib/fda/dailymed", () => ({ labelMeta: vi.fn(async () => null) }));
vi.mock("@/lib/fda/rxnav", async (original) => {
  const real = (await import("@/lib/fda/__fixtures__/real-demo.json")).default as unknown as { products: Record<string, unknown>; groups: Record<string, { generic: { rxcui: string }; members: { rxcui: string }[] }> };
  return {
    ...(await original<typeof import("@/lib/fda/rxnav")>()),
    lookupNdc: async (ndc: string) => ({ product: real.products[ndc] ?? null, ambiguous: false }),
    drugGroup: async (rxcui: string) => Object.values(real.groups).find((g) => g.generic.rxcui === rxcui || g.members.some((m) => m.rxcui === rxcui)) ?? null,
    approximateTerm: async () => null,
  };
});
const { runBottleCheck } = await import("./check-bottle");

const LABEL = { ndc: "70010-065", drugName: "Metformin HCl", strength: "1,000 mg", form: "tablet" };
const COUNT = 6, ODD = 4;
const spot = (i: number): { cx: number; cy: number } => ({ cx: 160 + (i % 3) * 330, cy: 300 + Math.floor(i / 3) * 360 });
/** Six white pills. Pill 4 can be drawn yellow and shorter, so it also looks different. */
const scene = (different: boolean): Promise<Buffer> => layout(Array.from({ length: COUNT }, (_, i) => ({ ...spot(i), rx: different && i === ODD - 1 ? 45 : 60, ry: 33, color: different && i === ODD - 1 ? "#efd070" : "#f2f0ea" })), { gradient: true });
const good = recorded.g12 as PillReading;
const says = (print: string[], sure: number, base: PillReading = good): PillReading => ({ ...structuredClone(base), imprintSides: print, imprintConfidence: sure });

/** Every close-up reads the label's print, except the odd pill's, which is told apart by the order the crops are asked for. */
let extraReads = 0;
beforeEach(() => { extraReads = 0; });
async function run({ different = false, close, photo, third }: { different?: boolean; close: PillReading; photo: PillReading | "fails"; third?: PillReading }): ReturnType<typeof runBottleCheck> {
  const image = await scene(different);
  const { width = 0, height = 0 } = await (await import("sharp")).default(image).metadata();
  let asked = 0;
  const readPill = async (_image: ImageInput, options: { maxRetries?: number }): Promise<PillReading> => {
    if (options.maxRetries === 0) { extraReads++; if (!third) throw new Error("no third reading"); return structuredClone(third); }
    return structuredClone(++asked === ODD ? close : good);
  };
  const readPhoto = async (): Promise<AiPhotoReading> => {
    if (photo === "fails") throw new Error("the look failed");
    return { pills: Array.from({ length: COUNT }, (_, i) => { const p = i === ODD - 1 ? photo : good; return { x: spot(i).cx / width, y: spot(i).cy / height, imprintSides: p.imprintSides, imprintConfidence: p.imprintConfidence, colors: p.colors as AiPhotoReading["pills"][number]["colors"], colorConfidence: p.colorConfidence, shape: p.shape ?? "", shapeConfidence: p.shapeConfidence }; }) };
  };
  return runBottleCheck({ mediaType: "image/jpeg", base64: "" }, image, async () => {}, () => {}, { label: LABEL, readPill, readPhoto, readFlags: agrees, checkAnyway: true });
}

describe("a check with the whole-photo look", () => {
  it("a wrong print half seen in the close-up and seen again in the photo turns red, with no third reading", async () => {
    const result = await run({ close: says(["TYLENOL", "500"], 0.5), photo: says(["TYLENOL 500"], 0.7) });
    expect(result?.pills[ODD - 1].result.verdict).toBe("MISMATCH");
    expect(result?.decision.verdict).toBe("MISMATCH");
    expect(extraReads).toBe(0);
  });
  it("the label's own print half seen twice is confirmed", async () => {
    const result = await run({ close: says(good.imprintSides, 0.5), photo: says(good.imprintSides, 0.6) });
    expect(result?.pills[ODD - 1].result.verdict).toBe("MATCH");
    expect(result?.decision.verdict).toBe("MATCH");
  });
  it("a sure close-up of the label's print is not called fine when the photo reads something else", async () => {
    const result = await run({ close: says(good.imprintSides, 0.75), photo: says(["TYLENOL 500"], 0.8), third: says(["C 5"], 0.4) });
    expect(result?.pills[ODD - 1].result.verdict).toBe("UNSURE");
    expect(result?.pills[ODD - 1].consensus).toBeUndefined();
    expect(result?.decision.verdict).not.toBe("MATCH");
  });
  it("a print only the photo saw can't be waved through because the pill looks like the others", async () => {
    const result = await run({ close: says([], 0.3), photo: says(["TYLENOL 500"], 0.8) });
    expect(result?.pills[ODD - 1].result.verdict).toBe("UNSURE");
    expect(result?.pills[ODD - 1].consensus).toBeUndefined();
    expect(["MATCH", "LOOKS_RIGHT"]).not.toContain(result?.decision.verdict);
  });
  it("and it turns red once a close-up reads it too", async () => {
    const result = await run({ close: says([], 0.3), photo: says(["TYLENOL 500"], 0.7), third: says(["TYLENOL 500"], 0.6) });
    expect(result?.pills[ODD - 1].result.verdict).toBe("MISMATCH");
  });
  it("a different-looking pill with no print is never red and never fine", async () => {
    const result = await run({ different: true, close: says([], 0.6), photo: says([], 0.9) });
    expect(result?.pills[ODD - 1].result.verdict).toBe("UNSURE");
    expect(result?.pills[ODD - 1].odd).toBeTruthy();
    expect(["MATCH", "LOOKS_RIGHT"]).not.toContain(result?.decision.verdict);
  });
  it("a failed look leaves the older rule: a half-seen print is read twice", async () => {
    const result = await run({ close: says(["TYLENOL", "500"], 0.6), photo: "fails", third: says(["TYLENOL", "500"], 0.6) });
    expect(extraReads).toBe(1);
    expect(result?.pills[ODD - 1].result.verdict).toBe("MISMATCH");
  });
});
