// The ways a code review found for a wrong pill to come out as "matches", or a right pill as red. Every reading is made
// up; the FDA records are real recorded ones. The odd pill is always number 4 of 6, the other five read the label's print.
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import type { ReadOptions } from "@/lib/ai/client";
import type { AiPhotoReading } from "@/lib/ai/schemas";
import { compareImprint } from "@/lib/match/imprint";
import type { PillReading } from "@/lib/verdict-engine";
import recorded from "./__fixtures__/real-readings.json";
import { MAX_EXTRA_READS } from "./double-read";
import { segmentBottle } from "./segment";
import { layout } from "./test-scenes";
import type { BottlePill, BottleResult } from "./types";
import { agrees, agreesBut } from "./test-witness";

type Product = { imprintRaw?: string };
type Records = { products: Record<string, Product | null>; groups: Record<string, { generic: { rxcui: string }; members: { rxcui: string }[] }> };
vi.mock("@/lib/redis", () => ({ getRedis: () => null, key: (v: string) => "sl:" + v }));
vi.mock("@/lib/fda/dailymed", () => ({ labelMeta: vi.fn(async () => null) }));
vi.mock("@/lib/fda/rxnav", async (original) => {
  const real = (await import("@/lib/fda/__fixtures__/real-demo.json")).default as unknown as Records;
  return {
    ...(await original<typeof import("@/lib/fda/rxnav")>()),
    lookupNdc: async (ndc: string) => ({ product: real.products[ndc] ?? null, ambiguous: false }),
    drugGroup: async (rxcui: string) => Object.values(real.groups).find((g) => g.generic.rxcui === rxcui || g.members.some((m) => m.rxcui === rxcui)) ?? null,
    approximateTerm: async () => null,
  };
});
const { runBottleCheck } = await import("./check-bottle");
const { products } = (await import("@/lib/fda/__fixtures__/real-demo.json")).default as unknown as Records;
const ndcOf = (imprint: string): string => Object.keys(products).find((ndc) => products[ndc]?.imprintRaw === imprint)!;

const METFORMIN = { ndc: ndcOf("G;12"), drugName: "Metformin HCl", strength: "1,000 mg", form: "tablet" };
const AMOXICILLIN = { ndc: ndcOf("93;2263"), drugName: "Amoxicillin", strength: "500 mg", form: "tablet" };
const says = (imprintConfidence: number, ...imprintSides: string[]): PillReading => ({ ...structuredClone(recorded.g12 as PillReading), imprintSides, imprintConfidence });
const BLANK = says(0.9);
const spot = (i: number): { cx: number; cy: number } => ({ cx: 160 + (i % 3) * 330, cy: 300 + Math.floor(i / 3) * 360 });
const ODD = 3, PILLS = 6;

type Looks = { close: PillReading; photo: PillReading; third?: PillReading; readFlags?: typeof agrees };
/** One pill's close-up, its reading in the whole photo, and the extra look (none given = that look fails). */
async function check(label: typeof METFORMIN, good: PillReading, { close, photo, third, readFlags = agrees }: Looks): Promise<{ pill: BottlePill; bottle: BottleResult["decision"]; extra: number }> {
  const image = await layout(Array.from({ length: PILLS }, (_, i) => ({ ...spot(i), rx: 60, ry: 33 })), { gradient: true });
  const { width = 1, height = 1 } = await sharp(image).metadata();
  let asked = 0, extra = 0;
  const readPill = async (_image: unknown, options: ReadOptions): Promise<PillReading> => {
    if (options.maxRetries !== 0) return structuredClone(asked++ === ODD ? close : good);
    extra++;
    if (!third) throw new Error("The extra look failed");
    return structuredClone(third);
  };
  const readPhoto = async (): Promise<AiPhotoReading> => ({ pills: Array.from({ length: PILLS }, (_, i) => {
    const { imprintSides, imprintConfidence, colors, colorConfidence, shape, shapeConfidence } = i === ODD ? photo : good;
    return { x: spot(i).cx / width, y: spot(i).cy / height, imprintSides, imprintConfidence, colors: colors as AiPhotoReading["pills"][number]["colors"], colorConfidence, shape: shape ?? "", shapeConfidence };
  }) });
  const result = (await runBottleCheck({ mediaType: "image/jpeg", base64: "" }, image, async () => {}, () => {}, { label, checkAnyway: true, readPill, readPhoto, readFlags }))!;
  expect(result.pills.filter((_, i) => i !== ODD).map((p) => p.result.verdict)).toEqual(Array(PILLS - 1).fill("MATCH"));
  return { pill: result.pills[ODD], bottle: result.decision, extra };
}
const metformin = (looks: Looks) => check(METFORMIN, says(0.9, "G", "12"), looks);
const amoxicillin = (looks: Looks) => check(AMOXICILLIN, says(0.9, "93", "2263"), looks);
const GREEN = ["MATCH", "LOOKS_RIGHT"];
function expectCantTell({ pill, bottle }: Awaited<ReturnType<typeof check>>): void {
  expect(pill.result.verdict).toBe("UNSURE");
  expect(pill.consensus).toBeUndefined();
  expect(GREEN).not.toContain(bottle.verdict);
}

describe("a wrong pill never comes out as a match", () => {
  it.each<[string, Looks]>([
    ["one letter away, nearly sure", { close: says(0.65, "G", "13"), photo: says(0.36, "G", "12"), third: says(0.6, "G", "12") }],
    ["another print, nearly sure", { close: says(0.69, "FH1"), photo: says(0.36, "G", "12"), third: says(0.6, "G", "12") }],
    ["another print against two even looks", { close: says(0.69, "FH1"), photo: says(0.5, "G", "12"), third: says(0.5, "G", "12") }],
    ["the whole photo saw the other print", { close: says(0.5, "G", "12"), photo: says(0.69, "TYLENOL 500"), third: says(0.5, "G", "12") }],
  ])("two weak looks at the label's print don't beat a better look at something else: %s", async (_name, looks) => expectCantTell(await metformin(looks)));

  it("two looks at half the print don't beat one that saw a number the label doesn't have", async () =>
    expectCantTell(await amoxicillin({ close: says(0.65, "93", "1174"), photo: says(0.5, "93"), third: says(0.7, "93") })));

  it.each<[string, Looks | undefined, Looks | undefined]>([
    ["half the label's print, and 1174 beside it", undefined, { close: says(0.8, "93"), photo: says(0.95, "93", "1174") }],
    ["the same, with a third look that agrees with the half", undefined, { close: says(0.8, "93"), photo: says(0.95, "93", "1174"), third: says(0.9, "93") }],
    ["a whole other print beside the 12", { close: says(0.8, "12"), photo: says(0.95, "12", "XYZ 999") }, undefined],
    ["a second number beside the 12", { close: says(0.75, "12"), photo: says(0.69, "12", "93") }, undefined],
  ])("extra print seen only in the whole photo counts against it: %s", async (_name, onMetformin, onAmoxicillin) => expectCantTell(onMetformin ? await metformin(onMetformin) : await amoxicillin(onAmoxicillin!)));

  it.each<[string, Looks]>([
    ["the photo shows no print, the extra look fails", { close: says(0.5, "G", "12"), photo: BLANK }],
    ["the photo shows no print, nor does the extra look", { close: says(0.5, "G", "12"), photo: BLANK, third: says(0.2) }],
    ["the photo only guessed, the extra look saw something else", { close: says(0.55, "G", "12"), photo: says(0.1, "G", "12"), third: says(0.45, "FH1") }],
    ["the photo read it weakly, the extra look fails", { close: says(0.55, "G", "12"), photo: says(0.36, "G", "12") }],
  ])("same-looking pills never stand in for a second look: %s", async (_name, looks) => expectCantTell(await metformin(looks)));

  it.each<[string, Looks | undefined, Looks | undefined]>([
    ["a poor close-up of the whole print", { close: says(0.35, "G", "12"), photo: says(0.6, "G", "12") }, undefined],
    ["a poor whole-photo look at the whole print", { close: says(0.6, "G", "12"), photo: says(0.49, "G", "12") }, undefined],
    ["a poor extra look", { close: says(0.6, "G", "12"), photo: BLANK, third: says(0.45, "G", "12") }, undefined],
    ["a poor whole-photo look at one side", undefined, { close: says(0.69, "2263"), photo: says(0.45, "2263") }],
    ["a poor close-up of one side", undefined, { close: says(0.4, "2263"), photo: says(0.9, "2263") }],
  ])("a look under 0.5 is a guess, so it can't be half of a match: %s", async (_name, onMetformin, onAmoxicillin) => expectCantTell(onMetformin ? await metformin(onMetformin) : await amoxicillin(onAmoxicillin!)));

  it.each([["30;A2", "A230"], ["93;11", "1193"], ["93;2263", "226393"], ["54;27", "2754"], ["10;325", "32510"]])("two numbers of %s glued the other way round, %s, may be another print", (listed, read) =>
    expect(compareImprint(listed, [read])).toMatchObject({ result: "close", requiresExact: true }));
  it("so a pill that reads that way is not a match, and the pills around it don't vouch for it", async () =>
    expectCantTell(await amoxicillin({ close: says(0.9, "226393"), photo: says(0.9, "226393") })));
});

describe("flat-sided pills pushed together", () => {
  const W = 120, H = 60;
  const bar = (x: number, y: number, r: number): string => `<rect x="${x}" y="${y}" width="${W}" height="${H}" rx="${r}" fill="#f2f0ea"/>`;
  const scene = (touching: number, r: number, turn = 0): Promise<Buffer> => {
    const alone = Array.from({ length: 6 }, (_, i) => bar(100 + (i % 3) * 330, 120 + Math.floor(i / 3) * 200, r)).join("");
    const stack = Array.from({ length: touching }, (_, k) => bar(440, 600 + k * H, r)).join("");
    return sharp(Buffer.from(`<svg width="1200" height="1000"><rect width="100%" height="100%" fill="#2f2f33"/>${alone}<g transform="rotate(${turn} 500 700)">${stack}</g></svg>`)).png().toBuffer();
  };
  it.each([2, 3, 4].flatMap((n) => [2, 5, 8, 12].map((r) => [n, r] as const)))("%i of them (corner %i) are never numbered as one pill", async (n, r) => {
    const found = await segmentBottle(await scene(n, r));
    expect(found.boxes).toHaveLength(6);
    expect(found.clumps.map((c) => c.kind)).toEqual(["touching"]);
  });
  it.each([17, 45, 73])("nor when the block lies at %i degrees", async (turn) => {
    const found = await segmentBottle(await scene(3, 5, turn));
    expect(found.boxes).toHaveLength(6);
    expect(found.clumps.map((c) => c.kind)).toEqual(["touching"]);
  });
});

describe("a right pill doesn't go red on a misread", () => {
  it("two poor looks that differ are not proof of another print", async () =>
    expect((await amoxicillin({ close: says(0.5, "9226"), photo: says(0.5, "922") , third: says(0.6, "93", "2263") })).pill.result.verdict).toBe("UNSURE"));

  it.each<[string, Looks, number]>([
    ["the whole photo was not sure", { close: says(0.9, "98", "2253"), photo: says(0.5, "93", "2253") }, 1],
    ["the whole photo shows no print", { close: says(0.9, "98", "2253"), photo: BLANK }, 1],
    ["the extra look read the label's print", { close: says(0.9, "98", "2253"), photo: BLANK, third: says(0.9, "93", "2263") }, 1],
    ["the extra look was poor", { close: says(0.9, "98", "2253"), photo: BLANK, third: says(0.5, "98", "2253") }, 1],
  ])("one sure look at a print a slip away is not enough: %s", async (_name, looks, extra) => {
    const got = await amoxicillin(looks);
    expect(got.pill.result.verdict).toBe("UNSURE");
    expect(got.extra).toBe(extra);
  });
  it("two sure looks at it are", async () => {
    expect((await amoxicillin({ close: says(0.9, "98", "2253"), photo: BLANK, third: says(0.9, "98", "2253"), readFlags: agreesBut(ODD) })).pill.result.verdict).toBe("MISMATCH");
    expect((await amoxicillin({ close: says(0.9, "98", "2253"), photo: says(0.8, "98", "2253"), readFlags: agreesBut(ODD) })).pill.result.verdict).toBe("MISMATCH");
  });
});

describe("what still works", () => {
  it("a print that is clearly not the label's is red after one look, without an extra one", async () => {
    const got = await metformin({ close: says(0.95, "TYLENOL 500"), photo: BLANK });
    expect(got.pill.result.verdict).toBe("MISMATCH");
    expect(got.extra).toBe(0);
  });
  it("two fair looks at the label's whole print are a match", async () => expect((await metformin({ close: says(0.5, "G", "12"), photo: says(0.5, "G", "12") })).pill.result.verdict).toBe("MATCH"));
  it("a poor look at another print keeps two good ones from being enough", async () => expect((await metformin({ close: says(0.3, "FH1"), photo: says(0.6, "G", "12"), third: says(0.6, "G", "12") })).pill.result.verdict).toBe("UNSURE"));
  it("the extra looks have a limit", () => expect(MAX_EXTRA_READS).toBe(5));
});
