// A label without an NDC doesn't say which maker's version is in the bottle, so a pink pill is no contradiction at first.
// Once a photo shows that the pills are the white version, that pink pill is another pill, whichever photo it was in.
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import type { DrugGroup } from "@/lib/fda/rxnav";
import type { Product } from "@/lib/fda/types";
import type { PillReading } from "@/lib/verdict-engine";
import type { SegmentedBottle } from "./segment";
import type { BottleResult } from "./types";

const fda = vi.hoisted(() => ({ group: null as unknown }));
vi.mock("@/lib/redis", () => ({ getRedis: () => null, key: (v: string) => "sl:" + v }));
vi.mock("@/lib/fda/dailymed", () => ({ labelMeta: vi.fn(async () => null) }));
vi.mock("@/lib/fda/rxnav", async (original) => ({
  ...(await original<typeof import("@/lib/fda/rxnav")>()),
  lookupNdc: async () => ({ product: null, ambiguous: false }), drugGroup: async () => fda.group, approximateTerm: async () => (fda.group as DrugGroup).generic,
}));
const { runBottleCheck, runBottleFollowUp } = await import("./check-bottle");
const { getBottleResult, saveBottleResult } = await import("@/lib/result-store");
const { againstMatched, lookOf, withLooks } = await import("./seen-looks");
const real = (await import("@/lib/fda/__fixtures__/real-demo.json")).default as unknown as { groups: Record<string, DrugGroup> };
fda.group = Object.values(real.groups).find((g) => g.products.some((p) => p.imprintRaw === "93;2263"))!;
const products = (fda.group as DrugGroup).products, white = products.find((p) => p.imprintRaw === "93;2263")!, pink = products.find((p) => p.imprintRaw === "A;66")!;
const LABEL = { ndc: null, drugName: "Amoxicillin", strength: "500 mg", form: "tablet" };

const GOOD: PillReading = { imprintSides: ["93", "2263"], imprintConfidence: 0.95, colors: ["white"], colorConfidence: 0.95, shape: "oval", shapeConfidence: 0.95, form: "tablet", pillVisible: true, multiplePills: false };
const BLANK: PillReading = { ...GOOD, imprintSides: [], imprintConfidence: 0.2 };
const PINK: PillReading = { ...BLANK, colors: ["pink"] }, YELLOW: PillReading = { ...BLANK, colors: ["yellow"] }, MAKER: PillReading = { ...GOOD, imprintSides: ["A", "66"] };
const PHOTO = await sharp({ create: { width: 1000, height: 1000, channels: 3, background: "#456" } }).png().toBuffer();
const boxes = [0.05, 0.3, 0.55, 0.8].map((x) => ({ x, y: 0.4, width: 0.1, height: 0.1 })), elsewhere = boxes.map((b, i) => ({ ...b, x: b.x + (i % 2 ? 0.04 : 0), y: i % 2 ? 0.1 : 0.75 }));
const segmented = (at: typeof boxes): SegmentedBottle => ({ boxes: at, crops: at.map((_, i) => Buffer.from(String(i))), clumps: [], outlines: at.map(() => undefined), features: at.map(() => ({ length: 100, width: 60, aspect: 1.67, area: 0.006, relativeArea: 1, lab: [91, 2, 17] })), image: { width: 1000, height: 1000 } }) as unknown as SegmentedBottle;
async function snap(pills: readonly PillReading[], previous?: BottleResult, more: Record<string, unknown> = {}): Promise<BottleResult> {
  const at = previous ? elsewhere : boxes, one = (image: { base64: string }): PillReading => pills[Number(Buffer.from(image.base64, "base64").toString())] ?? GOOD;
  const dependencies = { label: LABEL, checkAnyway: true, prepared: segmented(at), readPill: async (image: { base64: string }) => structuredClone(one(image)), ...more,
    readPhoto: async () => ({ pills: pills.map((p, i) => ({ ...structuredClone(p), x: at[i].x + 0.05, y: at[i].y + 0.05 })) }), readFlags: async () => ({ pills: pills.map((_, i) => ({ x: at[i].x + 0.05, y: at[i].y + 0.05, print: "", answer: "matches" as const })) }) };
  const result = previous ? await runBottleFollowUp(previous, PHOTO, async () => {}, () => {}, dependencies as never) : await runBottleCheck({ mediaType: "image/jpeg", base64: "" }, PHOTO, async () => {}, () => {}, dependencies as never);
  return (await getBottleResult(await saveBottleResult(result!)))!.result;
}
const four = (...last: PillReading[]): PillReading[] => [GOOD, GOOD, GOOD, GOOD].map((g, i) => last[i - 4 + last.length] ?? g);
const FINE = "MATCH";

describe("no NDC on the label", () => {
  it("four right pills are fine, also after a photo in which they lay blank side up", async () => {
    expect((await snap(four())).decision.verdict).toBe(FINE);
    expect((await snap(four(), await snap(four(BLANK, BLANK, BLANK, BLANK)))).decision.verdict).toBe(FINE);
  });
  it.each([["pink", PINK], ["yellow", YELLOW], ["another maker's print", MAKER]])("a pill of another version in photo 1 is still there in photo 2 and 3: %s", async (_name, other) => {
    const first = await snap(four(BLANK, BLANK, BLANK, other)); expect(first.decision.verdict).not.toBe(FINE);
    const second = await snap(four(), first); expect(second.decision.verdict).toBe("UNSURE"); expect(second.earlier?.held).toBe(true);
    expect((await snap(four(), second)).decision.verdict).toBe("UNSURE");
  });
  it("not forgotten either when the photo between says nothing about it", async () => {
    const between = await snap(four(BLANK, BLANK, BLANK, BLANK), await snap(four(BLANK, BLANK, BLANK, PINK)));
    expect((await snap(four(), between)).decision.verdict).toBe("UNSURE");
  });
  it("another photo of the bottle says it, not the one this photo follows", async () => {
    const sameBottle = async () => ({ open: [], running: false, looks: [lookOf(PINK)] });
    const result = await snap(four(), undefined, { sameBottle }); expect(result.decision.verdict).toBe("UNSURE"); expect(result.earlier?.held).toBe(true);
    expect((await snap(four(), undefined, { sameBottle: async () => ({ open: [], running: false, looks: [lookOf(BLANK), lookOf(GOOD)] }) })).decision.verdict).toBe(FINE);
  });
  it("the photo hands on every look it had", async () => {
    let told: unknown; await snap(four(BLANK, BLANK, BLANK, PINK), undefined, { sameBottle: async (_open: unknown, _versions: unknown, looks: unknown) => { told = looks; return { open: [], running: false, looks: [] }; } });
    expect(told).toEqual(expect.arrayContaining([lookOf(PINK), lookOf(BLANK)]));
  });
  it("a check that stops hands them on too", async () => {
    let told: unknown; const readPhoto = async () => { throw new Error("gone"); };
    await expect(runBottleCheck({ mediaType: "image/jpeg", base64: "" }, PHOTO, async () => {}, () => {}, { label: LABEL, checkAnyway: true, prepared: segmented(boxes), readPhoto, readPill: async () => PINK, readFlags: async () => { throw new Error("gone"); },
      sameBottle: async () => { throw new Error("no storage"); }, onStopped: (looks: unknown) => { told = looks; } } as never)).rejects.toThrow();
    expect(told).toEqual([lookOf(PINK)]);
  });
});

describe("judging looks by the records that matched", () => {
  const judge = (r: Partial<PillReading>, matched: Product[]) => againstMatched([lookOf({ ...GOOD, ...r })], matched, "Amoxicillin");
  it("each look has to fit one of them", () => {
    expect(judge({}, [white])).toBe(false); expect(judge(PINK, [white])).toBe(true); expect(judge(PINK, [white, pink])).toBe(false);
    expect(judge(MAKER, [white])).toBe(true); expect(judge({ imprintSides: ["2263"] }, [white])).toBe(false); expect(judge(BLANK, [white])).toBe(false);
    expect(judge({ guess: { drugName: "Tramadol", strength: "50 mg" }, imprintSides: [] }, [white])).toBe(true);
  });
  it("nothing matched, nothing to judge by", () => expect(judge(PINK, [])).toBe(false));
  it("the same look is kept once", () => expect(withLooks([lookOf(GOOD)], [lookOf(structuredClone(GOOD)), lookOf(PINK)])).toHaveLength(2));
});
