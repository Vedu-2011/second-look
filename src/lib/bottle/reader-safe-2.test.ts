// A second review found seven more ways a wrong pill could come out as "matches". Each one is here, through the real
// check. The readings are made up; the FDA records are real recorded ones. The odd pill is always number 4 of 6.
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReadOptions } from "@/lib/ai/client";
import type { AiPhotoReading } from "@/lib/ai/schemas";
import type { DrugGroup } from "@/lib/fda/rxnav";
import type { Product } from "@/lib/fda/types";
import { colorsFromCodes } from "@/lib/match/color";
import { shapeFromCode } from "@/lib/match/shape";
import type { PillReading } from "@/lib/verdict-engine";
import alike from "./__fixtures__/alike-prints.json";
import recorded from "./__fixtures__/real-readings.json";
import { layout } from "./test-scenes";
import type { BottleResult } from "./types";
import { agrees, agreesBut } from "./test-witness";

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
type Looks = { close: PillReading[]; photo: PillReading[]; third?: PillReading; stray?: Stray; label?: typeof NO_NDC & { ndc?: string }; previous?: BottleResult; readFlags?: typeof agrees };
async function check({ close, photo, third, stray, label = LABEL, previous, readFlags = agrees }: Looks): Promise<BottleResult> {
  const image = await layout(Array.from({ length: PILLS }, (_, i) => ({ ...spot(i), rx: 60, ry: 33 })), { gradient: true });
  const { width = 1, height = 1 } = await sharp(image).metadata();
  let at = 0;
  const readPill = async (_image: unknown, options: ReadOptions): Promise<PillReading> => {
    if (options.maxRetries !== 0) return structuredClone(close[at++ % close.length]);
    if (!third) throw new Error("The extra look failed");
    return structuredClone(third);
  };
  const placed = ({ reading, x, y }: Stray): AiPhotoReading["pills"][number] => {
    const { imprintSides, imprintConfidence, colors, colorConfidence, shape, shapeConfidence } = reading;
    return { x, y, imprintSides, imprintConfidence, colors: colors as AiPhotoReading["pills"][number]["colors"], colorConfidence, shape: shape ?? "", shapeConfidence };
  };
  const readPhoto = async (): Promise<AiPhotoReading> => ({ pills: [...photo.map((reading, i) => placed({ reading, x: spot(i).cx / width, y: spot(i).cy / height })), ...(stray ? [placed(stray)] : [])] });
  const dependencies = { label, checkAnyway: true, readPill, readPhoto, readFlags };
  const result: Known = previous ? await runBottleFollowUp(previous, image, async () => {}, () => {}, dependencies)
    : await runBottleCheck({ mediaType: "image/jpeg", base64: "" }, image, async () => {}, () => {}, dependencies);
  if (!result) throw new Error("No result");
  return result;
}
const verdicts = (r: BottleResult): string[] => r.pills.map((p) => p.result.verdict);
const GREEN = ["MATCH", "SAME_MEDICINE_DIFFERENT_MAKER"], FINE = ["MATCH", "LOOKS_RIGHT"];
const useOnly = (imprintRaw: string, title = amoxicillin.title): void => {
  fda.product = { ...amoxicillin, title, imprintRaw, imprintTokens: imprintRaw.split(/[;.]/) };
  fda.group = { ...makers, products: [fda.product as Product] };
};
beforeEach(() => { fda.product = amoxicillin; fda.group = makers; });

it("the made-up bottle does match when every pill reads the label's print", async () => {
  const result = await check({ close: all(GOOD), photo: all(GOOD) });
  expect(verdicts(result)).toEqual(Array(PILLS).fill("MATCH"));
  expect(result.decision.verdict).toBe("MATCH");
});

describe("1 and 2: another real medicine whose print is like the label's, or has the same maker's number", () => {
  const records = alike as Product[];
  const record = (print: string): Product => records.find((p) => p.imprintRaw === print)!;
  const as = (p: Product, confidence: number, ...sides: string[]): PillReading => ({ ...says(confidence, ...sides), colors: colorsFromCodes(p.colorCodes), shape: shapeFromCode(p.shapeCode), colorConfidence: 0.9, shapeConfidence: 0.9 } as PillReading);
  it.each([["B50", "850"], ["132", "L32"], ["G18", "618"], ["93;7253", "93;1113"]])("label %s, pill %s", async (onLabel, onPill) => {
    const mine = record(onLabel), other = record(onPill), wrong = as(other, 0.95, onPill.split(";")[0]), right = as(mine, 0.9, ...onLabel.split(";"));
    fda.product = mine;
    fda.group = { generic: { rxcui: mine.rxcui, name: mine.title, tty: "SCD" }, members: [], products: [mine] };
    const label = { ndc: mine.ndc10 ?? "", drugName: mine.title!.split(" ")[0], strength: "", form: "tablet" };
    const whole = await check({ close: all(wrong), photo: all(wrong), third: wrong, label }), one = await check({ close: oneOdd(right, wrong), photo: oneOdd(right, wrong), third: wrong, label });
    for (const verdict of [...verdicts(whole), verdicts(one)[ODD]]) expect(GREEN).not.toContain(verdict);
    expect(verdicts(one).filter((_, i) => i !== ODD)).toEqual(Array(PILLS - 1).fill("MATCH"));
    expect(whole.decision.verdict).not.toBe("MATCH");
    expect(one.decision.verdict).not.toBe("MATCH");
  });
  it("only the maker's number, on one pill or on all of them", async () => {
    expect(GREEN).not.toContain(verdicts(await check({ close: oneOdd(GOOD, says(0.75, "93")), photo: oneOdd(GOOD, BLANK) }))[ODD]);
    const whole = await check({ close: all(says(0.9, "93")), photo: all(says(0.9, "93")) });
    expect(verdicts(whole)).toEqual(Array(PILLS).fill("UNSURE"));
    expect(FINE).not.toContain(whole.decision.verdict);
  });
  it("the maker's number, while the look at the whole photo half-reads another number", async () => {
    const result = await check({ close: oneOdd(GOOD, says(0.75, "93")), photo: oneOdd(GOOD, says(0.49, "93", "1174")) });
    expect(GREEN).not.toContain(verdicts(result)[ODD]);
    expect(FINE).not.toContain(result.decision.verdict);
  });
});

describe("3: two poor looks at half a print, when the whole photo shows nothing", () => {
  it.each([["the maker's number", ["93"]], ["half of another maker's print", ["961"]], ["two digits", ["66"]]])("%s", async (_name, sides) => {
    for (const label of [LABEL, NO_NDC]) {
      const poor = says(0.5, ...sides), result = await check({ close: oneOdd(GOOD, poor), photo: oneOdd(GOOD, BLANK), third: poor, label });
      expect(GREEN).not.toContain(verdicts(result)[ODD]);
    }
  });
});

describe("4: the point in a strength", () => {
  it.each([["LUPIN;25", "2.5"], ["LUPIN;2;5", "25"], ["LUPIN;2.5", "25"]])("record %s, pill %s", async (raw, onPill) => {
    useOnly(raw);
    const wrong = says(0.95, "LUPIN", onPill);
    for (const verdict of verdicts(await check({ close: all(wrong), photo: all(wrong), third: wrong }))) expect(GREEN).not.toContain(verdict);
  });
  it.each([["LUPIN;25", "25"], ["LUPIN;2;5", "2.5"], ["LUPIN;2.5", "2.5"]])("the right strength still matches: record %s, pill %s", async (raw, onPill) => {
    useOnly(raw);
    const right = says(0.95, "LUPIN", onPill);
    expect(verdicts(await check({ close: all(right), photo: all(right), third: right }))).toEqual(Array(PILLS).fill("MATCH"));
  });
});

describe("5: a print that is on no numbered pill", () => {
  const away = { x: 0.97, y: 0.97 };
  it("keeps the bottle from being called fine, and says why", async () => {
    const result = await check({ close: all(GOOD), photo: all(GOOD), stray: { reading: says(0.95, "TYLENOL 500"), ...away } });
    expect(result.strayPrint).toBe(true);
    expect(result.decision).toMatchObject({ verdict: "UNSURE", title: "We may have missed a pill.", next: "pour_again" });
    expect(JSON.stringify(result.decision)).not.toContain("TYLENOL");
  });
  it("doesn't call it fine either when it is the label's own print: the pills can't be counted", async () => {
    const result = await check({ close: all(GOOD), photo: all(GOOD), stray: { reading: GOOD, ...away } });
    expect(result.strayPrint).toBeUndefined(); expect(result.decision).toMatchObject({ verdict: "UNSURE", title: "We couldn't count your pills for sure." });
  });
  it.each([["a blank", BLANK], ["a guess", says(0.3, "TYLENOL 500")]])("%s with no number may be a missed pill", async (_name, reading) => {
    const result = await check({ close: all(GOOD), photo: all(GOOD), stray: { reading, ...away } });
    expect(result.decision).toMatchObject({ verdict: "UNSURE", title: "We may have missed a pill." });
  });
});

it("6: a blank close-up with a poor look at a foreign print is not fine", async () => {
  for (const [close, print, confidence] of [[says(0.2), "TYLENOL 500", 0.45], [BLANK, "XYZ 999", 0.49]] as const) {
    const result = await check({ close: oneOdd(GOOD, close), photo: oneOdd(GOOD, says(confidence, print)) });
    expect(verdicts(result)[ODD]).toBe("UNSURE");
    expect(FINE).not.toContain(result.decision.verdict);
  }
});

describe("7: a pill that was red in an earlier photo", () => {
  const wrong = says(0.95, "93", "1174");
  it.each([["as the app sends it", false], ["with the pill marked as known and nothing to ask", true]])("stays red, %s", async (_name, changed) => {
    const first = await check({ close: oneOdd(GOOD, wrong), photo: oneOdd(GOOD, wrong), third: wrong, readFlags: agreesBut(ODD) });
    expect(verdicts(first)[ODD]).toBe("MISMATCH");
    const pills = first.pills.map((p, i) => (i === ODD && changed ? { ...p, result: { ...p.result, identifiedAs: { title: "Other" } as unknown as typeof p.result.identifiedAs } } : p));
    const previous = changed ? { ...first, pills, decision: { ...first.decision, asks: [], next: undefined } } : first;
    const later = await check({ close: all(GOOD), photo: all(GOOD), third: GOOD, previous });
    expect(verdicts(later)[ODD]).not.toBe("MATCH");
    expect(FINE).not.toContain(later.decision.verdict);
  });
});
