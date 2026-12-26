// A later break-in test found three more ways a bottle could be called fine: a label whose name and NDC disagree, a pill
// of another color with no NDC to compare it with, and a missed pill when the look at the whole photo doesn't line up. The readings are made up; the FDA records are real recorded ones. The odd pill is always number 4 of 6.
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReadOptions } from "@/lib/ai/client";
import type { AiFlags, AiPhotoReading } from "@/lib/ai/schemas";
import type { DrugGroup } from "@/lib/fda/rxnav";
import type { Product } from "@/lib/fda/types";
import type { PillReading } from "@/lib/verdict-engine";
import recorded from "./__fixtures__/real-readings.json";
import { layout } from "./test-scenes";
import type { BottleResult } from "./types";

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
const real = (await import("@/lib/fda/__fixtures__/real-demo.json")).default as unknown as { products: Record<string, Product | null>; groups: Record<string, DrugGroup> };
const amoxicillin = Object.values(real.products).find((p) => p?.imprintRaw === "93;2263")!;
const makers = Object.values(real.groups).find((g) => g.products.some((p) => p.productCode === amoxicillin.productCode))!;

const PILLS = 6, ODD = 3;
const LABEL = { ndc: "0093-2263-01", drugName: "Amoxicillin", strength: "500 mg", form: "tablet" };
const NO_NDC = { drugName: "Amoxicillin", strength: "500 mg", form: "tablet" };
const says = (imprintConfidence: number, ...imprintSides: string[]): PillReading => ({ ...structuredClone(recorded.g12 as PillReading), imprintSides, imprintConfidence });
const spot = (i: number): { cx: number; cy: number } => ({ cx: 160 + (i % 3) * 330, cy: 300 + Math.floor(i / 3) * 360 });
const all = (reading: PillReading): PillReading[] => Array<PillReading>(PILLS).fill(reading);
const oneOdd = (rest: PillReading, odd: PillReading): PillReading[] => all(rest).map((r, i) => (i === ODD ? odd : r));
const GOOD = says(0.9, "93", "2263"), BLANK = says(0.9);

type Known = BottleResult | null;
type Stray = { reading: PillReading; x: number; y: number };
type Looks = { close: PillReading[]; photo: PillReading[]; stray?: Stray; shift?: number; label?: typeof NO_NDC & { ndc?: string }; previous?: BottleResult };
async function check({ close, photo, stray, shift = 0, label = LABEL, previous }: Looks): Promise<BottleResult> {
  const image = await layout(Array.from({ length: PILLS }, (_, i) => ({ ...spot(i), rx: 60, ry: 33 })), { gradient: true });
  const { width = 1, height = 1 } = await sharp(image).metadata();
  let at = 0;
  const readPill = async (_image: unknown, options: ReadOptions): Promise<PillReading> => {
    if (options.maxRetries !== 0) return structuredClone(close[at++ % close.length]);
    throw new Error("The extra look failed");
  };
  const placed = ({ reading, x, y }: Stray): AiPhotoReading["pills"][number] => {
    const { imprintSides, imprintConfidence, colors, colorConfidence, shape, shapeConfidence } = reading;
    return { x, y, imprintSides, imprintConfidence, colors: colors as AiPhotoReading["pills"][number]["colors"], colorConfidence, shape: shape ?? "", shapeConfidence };
  };
  const readPhoto = async (): Promise<AiPhotoReading> => ({ pills: [...photo.map((reading, i) => placed({ reading, x: spot(i).cx / width, y: spot(i).cy / height + shift })), ...(stray ? [placed(stray)] : [])] });
  // The AI's own answer says nothing against any pill. Without an answer, no blank pill may be called the same as the rest.
  const readFlags = async (): Promise<AiFlags> => ({ pills: Array.from({ length: PILLS }, (_, i) => ({ x: spot(i).cx / width, y: spot(i).cy / height, print: "", answer: "cant_tell" as const })) });
  const dependencies = { label, checkAnyway: true, readPill, readPhoto, readFlags };
  const result: Known = previous ? await runBottleFollowUp(previous, image, async () => {}, () => {}, dependencies)
    : await runBottleCheck({ mediaType: "image/jpeg", base64: "" }, image, async () => {}, () => {}, dependencies);
  if (!result) throw new Error("No result");
  return result;
}
const verdicts = (r: BottleResult): string[] => r.pills.map((p) => p.result.verdict);
const FINE = ["MATCH", "LOOKS_RIGHT"];
beforeEach(() => { fda.product = amoxicillin; fda.group = makers; });

it("the made-up bottle does match, with an NDC and without one", async () => {
  for (const label of [LABEL, NO_NDC]) expect((await check({ close: all(GOOD), photo: all(GOOD), label })).decision.verdict).toBe("MATCH");
});

describe("1: the name on the label and its NDC are two medicines", () => {
  const metformin = Object.values(real.products).find((p) => p?.title?.startsWith("Metformin"))!;
  const other = { ...LABEL, ndc: metformin.ndc10 ?? "70010-065-01" }, G12 = structuredClone(recorded.g12 as PillReading);
  beforeEach(() => {
    fda.product = metformin;
    fda.group = Object.values(real.groups).find((g) => g.products.some((p) => p.productCode === metformin.productCode))!;
  });
  it("no pill matches, and the answer is about the label", async () => {
    const result = await check({ close: all(G12), photo: all(G12), label: other });
    expect(verdicts(result)).toEqual(Array(PILLS).fill("UNSURE"));
    expect(result.decision).toMatchObject({ verdict: "UNSURE", title: "We can't be sure what your label says." });
    expect((await check({ close: all(G12), photo: all(G12), label: { ...other, drugName: "Metformin", strength: "1000 mg" } })).decision.verdict).toBe("MATCH");
  });
  it("a second photo doesn't change that", async () => {
    const first = await check({ close: all(G12), photo: all(G12), label: other });
    const later = await check({ close: all(G12), photo: all(G12), label: other, previous: first });
    expect(verdicts(later)).toEqual(Array(PILLS).fill("UNSURE"));
    expect(later.decision.title).toBe("We can't be sure what your label says.");
  });
  it("a red pill stays red", async () => {
    const wrong = says(0.95, "TYLENOL", "500");
    expect((await check({ close: oneOdd(G12, wrong), photo: oneOdd(G12, wrong), label: other })).decision.verdict).toBe("MISMATCH");
  });
});

describe("2: no NDC, and a blank pill in another color and shape", () => {
  const blue: PillReading = { ...BLANK, colors: ["blue"], colorConfidence: 0.9, shape: "round", shapeConfidence: 0.9 };
  it.each([["both looks", blue, blue], ["only the close-up", blue, BLANK], ["only the whole photo", BLANK, blue]])("seen by %s", async (_name, close, photo) => {
    const result = await check({ close: oneOdd(GOOD, close), photo: oneOdd(GOOD, photo), label: NO_NDC });
    expect(result.pills[ODD].consensus).toBeUndefined();
    expect(result.pills[ODD].openPrint).toBe(true);
    expect(FINE).not.toContain(result.decision.verdict);
  });
  it("a blank pill that looks like the rest still looks right", async () => {
    expect((await check({ close: oneOdd(GOOD, BLANK), photo: oneOdd(GOOD, BLANK), label: NO_NDC })).decision.verdict).toBe("LOOKS_RIGHT");
  });
});

describe("3: a pill with no number", () => {
  const seventh = { reading: GOOD, x: 0.97, y: 0.97 }, SHIFT = 0.3;
  it("is not lost when the look at the whole photo doesn't line up with the pills", async () => {
    const result = await check({ close: all(GOOD), photo: all(GOOD), shift: SHIFT, stray: seventh });
    expect(result).toMatchObject({ strayPrint: true, decision: { verdict: "UNSURE", title: "We may have missed a pill." } });
  });
  it("nor is another color that such a look saw", async () => {
    const blue: PillReading = { ...BLANK, colors: ["blue"], colorConfidence: 0.9 };
    expect(FINE).not.toContain((await check({ close: all(GOOD), photo: oneOdd(GOOD, blue), shift: SHIFT })).decision.verdict);
  });
  it("is counted even when its point is on a numbered pill", async () => {
    const result = await check({ close: all(GOOD), photo: all(GOOD), stray: { reading: BLANK, x: spot(0).cx / 980 + 0.03, y: 0.32 } });
    expect(FINE).not.toContain(result.decision.verdict);
  });
  it.each([["blank", BLANK], ["a foreign print, hardly read", says(0.49, "IP", "190")], ["half of the label's print", says(0.9, "93")]])("counts when the look left some pills out: %s", async (_name, reading) => {
    for (const photo of [all(GOOD).slice(0, 4), all(GOOD)]) {
      const result = await check({ close: all(GOOD), photo, stray: { reading, x: 0.97, y: 0.97 } });
      expect(result).toMatchObject({ strayPrint: true, decision: { verdict: "UNSURE" } });
    }
  });
  it("a look that doesn't line up but saw just these pills changes nothing", async () => {
    expect((await check({ close: all(GOOD), photo: all(GOOD), shift: SHIFT })).decision.verdict).toBe("MATCH");
  });
});

it("4: half a number more than the label's print is another print", async () => {
  const half = says(0.9, "93", "2263½");
  expect(FINE).not.toContain((await check({ close: oneOdd(GOOD, half), photo: oneOdd(GOOD, half) })).decision.verdict);
});
