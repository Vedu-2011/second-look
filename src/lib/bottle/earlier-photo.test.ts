// A break-in round found that a second photo could quietly undo what the first one showed. These go through the real
// check, with the pills moved between the photos (so nothing is kept by position). Readings are made up; FDA records are real.
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import type { AiFlags, AiPhotoReading, AiPillGroupReading } from "@/lib/ai/schemas";
import type { ReadOptions } from "@/lib/ai/client";
import type { DrugGroup } from "@/lib/fda/rxnav";
import type { Product } from "@/lib/fda/types";
import type { PillReading } from "@/lib/verdict-engine";
import recorded from "./__fixtures__/real-readings.json";
import { leftOpen, standsIn, withEarlierPhoto, withOtherPhotos } from "./earlier-photo";
import { withoutMakerOnlyMatches } from "./maker-mark";
import { pileCropBox, pilePills } from "./pile";
import { segmentBottle } from "./segment";
import { layout } from "./test-scenes";
import type { BottleClump, BottleDecision, BottlePill, BottleResult } from "./types";
import { allMatch } from "./test-witness";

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
fda.product = amoxicillin;
fda.group = Object.values(real.groups).find((g) => g.products.some((p) => p.productCode === amoxicillin.productCode))!;

const LABEL = { ndc: "0093-2263-01", drugName: "Amoxicillin", strength: "500 mg", form: "tablet" };
type Spot = { cx: number; cy: number };
type Stray = { reading: PillReading; x: number; y: number };
const FIRST: readonly Spot[] = Array.from({ length: 6 }, (_, i) => ({ cx: 160 + (i % 3) * 330, cy: 300 + Math.floor(i / 3) * 360 }));
/** The same six pills after a new pour: no two photos line up, so every pill is read again. */
const MOVED: readonly Spot[] = [{ cx: 120, cy: 130 }, { cx: 520, cy: 190 }, { cx: 910, cy: 420 }, { cx: 300, cy: 520 }, { cx: 640, cy: 700 }, { cx: 150, cy: 860 }];
const says = (imprintConfidence: number, ...imprintSides: string[]): PillReading => ({ ...structuredClone(recorded.g12 as PillReading), imprintSides, imprintConfidence });
const GOOD = says(0.9, "93", "2263"), BLANK = says(0.9), WRONG = says(0.95, "G", "12"), SHARED = says(0.9, "12");
const with4 = (odd: PillReading): PillReading[] => FIRST.map((_, i) => (i === 3 ? odd : GOOD));
const asPhoto = (reading: PillReading, x: number, y: number): AiPhotoReading["pills"][number] => ({ x, y, imprintSides: reading.imprintSides, imprintConfidence: reading.imprintConfidence,
  colors: reading.colors as AiPhotoReading["pills"][number]["colors"], colorConfidence: reading.colorConfidence, shape: reading.shape ?? "", shapeConfidence: reading.shapeConfidence });

async function snap(spots: readonly Spot[], close: readonly PillReading[], previous?: BottleResult, options: { photo?: readonly PillReading[]; stray?: Stray; third?: PillReading } = {}): Promise<BottleResult> {
  const image = await layout(spots.map((s) => ({ ...s, rx: 60, ry: 33 })), { gradient: true }), { width = 1, height = 1 } = await sharp(image).metadata();
  const prepared = await segmentBottle(image), { photo = close, stray, third } = options;
  const nearest = (b: { x: number; y: number; width: number; height: number }): number => {
    const far = spots.map((s) => Math.hypot(s.cx - (b.x + b.width / 2) * width, s.cy - (b.y + b.height / 2) * height));
    return far.indexOf(Math.min(...far));
  };
  // The app may ask in any order, so each close-up is answered by the pill it shows.
  const whose = new Map(prepared.crops.map((crop, i) => [crop.toString("base64"), nearest(prepared.boxes[i])]));
  const readPill = async (crop: { base64: string }, given: ReadOptions): Promise<PillReading> => {
    const i = whose.get(crop.base64);
    if (given.maxRetries === 0 && third) return structuredClone(third);
    if (given.maxRetries === 0 || i === undefined) throw new Error("The extra look failed");
    return structuredClone(close[i]);
  };
  const readPhoto = async (): Promise<AiPhotoReading> => ({ pills: [...spots.map((s, i) => asPhoto(photo[i], s.cx / width, s.cy / height)), ...(stray ? [asPhoto(stray.reading, stray.x, stray.y)] : [])] });
  // The AI's own answer calls every pill a match, the wrong ones too.
  const readFlags = async (): Promise<AiFlags> => ({ pills: spots.map((s) => ({ x: s.cx / width, y: s.cy / height, print: "", answer: "matches" as const })) });
  const dependencies = { label: LABEL, checkAnyway: true, prepared, readPill, readPhoto, readFlags };
  const result = previous ? await runBottleFollowUp(previous, image, async () => {}, () => {}, dependencies)
    : await runBottleCheck({ mediaType: "image/jpeg", base64: "" }, image, async () => {}, () => {}, dependencies);
  if (!result) throw new Error("No result");
  return result;
}
const FINE = ["MATCH", "LOOKS_RIGHT"];

describe("a second photo of the same bottle", () => {
  it("really is a new pour here, and an ordinary one can still match", async () => {
    const first = await snap(FIRST, with4(BLANK)), second = await snap(MOVED, with4(GOOD), first);
    expect(second.followUp?.mode).toBe("fresh");
    expect(second.decision.verdict).toBe("MATCH");
    expect(second.earlier).toBeUndefined();
  });
  it.each([["lands blank side up", BLANK], ["shows only a shared 12", SHARED], ["reads as the label's own print", GOOD]])("does not undo a red pill that now %s", async (_name, now) => {
    const first = await snap(FIRST, with4(WRONG));
    expect(first.decision.verdict).toBe("MISMATCH");
    const second = await snap(MOVED, with4(now), first), third = await snap(FIRST, with4(now), second);
    for (const later of [second, third]) {
      expect(later.decision.verdict).toBe("MISMATCH");
      // The words blame the earlier photo only when no pill in this one is red by itself.
      if (!later.pills.some((p) => p.result.verdict === "MISMATCH")) expect(later.decision).toMatchObject({ title: "A pill in an earlier photo doesn't match your label.", asks: [], flagged: [] });
      expect(later.earlier?.red).toBe(true);
    }
  });
  it("does not forget a print that was on no numbered pill", async () => {
    const first = await snap(FIRST, with4(GOOD), undefined, { stray: { reading: WRONG, x: 0.5, y: 0.93 } });
    expect(first.strayPrint).toBe(true);
    const second = await snap(MOVED, with4(GOOD), first), third = await snap(FIRST, with4(GOOD), second);
    for (const later of [second, third]) expect(later.decision.verdict).toBe("UNSURE");
    const everything = [...MOVED, { cx: 880, cy: 880 }];
    // Seven clean pills now don't prove that the seventh is the one whose print was read. Only a new check gets past that.
    const all = await snap(everything, everything.map(() => GOOD), first);
    expect(FINE).not.toContain(all.decision.verdict); expect(all.earlier?.held).toBe(true);
  });
  it.each([["lands blank side up", BLANK], ["shows only a shared 12", SHARED]])("does not forget another medicine's print on an unsure pill that now %s", async (_name, now) => {
    const first = await snap(FIRST, with4(BLANK), undefined, { photo: with4(WRONG) });
    expect(first.pills[3].result.verdict).toBe("UNSURE");
    expect(FINE).not.toContain((await snap(MOVED, with4(now), first)).decision.verdict);
  });
  it.each([["blank", BLANK, BLANK], ["a poor 2263", says(0.4, "2263"), says(0.4, "93")]])("does not forget what the whole-photo look read when the close-ups showed %s", async (_name, close, third) => {
    // The third reading takes the photo's place in the stored evidence, so the photo's print has to be kept by itself.
    const first = await snap(FIRST, with4(close), undefined, { photo: with4(WRONG), third });
    expect(first.pills[3].result.verdict).toBe("UNSURE");
    expect(FINE).not.toContain((await snap(MOVED, with4(SHARED), first)).decision.verdict);
    expect(leftOpen(first, ["93;2263"])?.question).toBe(true);
  });
});

// A break-in round found answers that were heard once and then forgotten, because the pill they were about was never matched.
describe("every answer that was heard counts, for every photo after it", () => {
  const TRAMADOL = { guess: { drugName: "Tramadol", strength: "50 mg" } } as Partial<PillReading>;
  const all = (r: PillReading): PillReading[] => FIRST.map(() => r);
  it.each([
    ["another medicine's name on a blank pill", with4({ ...BLANK, ...TRAMADOL }), undefined],
    ["another medicine's name on every pill", all({ ...BLANK, ...TRAMADOL }), undefined],
    ["a faint other color on a blank pill", with4({ ...BLANK, colors: ["blue"], colorConfidence: 0.4 }), undefined],
    ["a faint other shape on a blank pill", with4({ ...BLANK, shape: "round", shapeConfidence: 0.4 }), undefined],
    ["a shape we have no word for", with4({ ...BLANK, unclear: true, odd: true }), undefined],
    ["a remark beside the label's own print", with4({ ...GOOD, unclear: true, odd: true }), undefined],
    ["a faint other color that only the whole photo shows", with4(BLANK), with4({ ...BLANK, colors: ["blue"], colorConfidence: 0.4 })],
  ])("%s", async (_name, close, photo) => {
    const first = await snap(FIRST, close, undefined, photo ? { photo } : {});
    expect(FINE).not.toContain(first.decision.verdict);
    const second = await snap(MOVED, all(GOOD), first), third = await snap(FIRST, all(GOOD), second);
    expect(FINE).not.toContain(second.decision.verdict); expect(FINE).not.toContain(third.decision.verdict);
  });
  it("a print the reader itself doubted proves nothing later, when the pill lies blank in the same place", async () => {
    const doubted: PillReading = { ...says(0.69, "93", "2263?"), unclear: true };
    const first = await snap(FIRST, with4(doubted)), blank = await snap(FIRST, with4(BLANK), first);
    expect(FINE).not.toContain(first.decision.verdict); expect(FINE).not.toContain(blank.decision.verdict);
    // It was only a doubt, so a photo that shows the whole print by itself answers it.
    expect((await snap(FIRST, with4(GOOD), blank)).decision.verdict).toBe("MATCH");
    expect((await snap(MOVED, all(GOOD), first)).decision.verdict).toBe("MATCH");
  });
  it("only an empty entry for a pill in the whole photo: not fine", async () => {
    expect((await snap(FIRST, all(GOOD))).decision.verdict).toBe("MATCH");
    const nothing = { ...BLANK, colors: [], shape: "" } as unknown as PillReading;
    expect(FINE).not.toContain((await snap(FIRST, all(GOOD), undefined, { photo: with4(nothing) })).decision.verdict);
  });
});

describe("pills nobody could read in an earlier photo", () => {
  const few = (n: number): readonly Spot[] => MOVED.slice(0, n), good = (n: number): PillReading[] => Array.from({ length: n }, () => GOOD);
  const NOTHING: PillReading = { ...BLANK, imprintConfidence: 0.2, colorConfidence: 0.1, shapeConfidence: 0.1 };
  it.each([["six it can't read, then one clear pill", good(6).map(() => NOTHING), 1], ["six blank ones, then three", good(6).map(() => BLANK), 3], ["two blank ones, then three", [BLANK, BLANK, ...good(4)], 3], ["two half prints, then one", [says(0.6, "2263"), says(0.6, "2263"), ...good(4)], 1]])("are not forgotten: %s", async (_name, close, left) => {
    const first = await snap(FIRST, close), second = await snap(few(left), good(left), first);
    expect(first.decision.verdict).not.toBe("MATCH");
    expect(second.decision.verdict).toBe("UNSURE");
    expect(second.decision.title).toBe("Your earlier photo had more pills.");
    const third = await snap(few(left), good(left), second);
    expect(FINE).not.toContain(third.decision.verdict);
  });
  it("are settled by a photo with as many pills that all match", async () => {
    const first = await snap(FIRST, FIRST.map(() => NOTHING)), second = await snap(few(1), good(1), first), third = await snap(MOVED, good(6), second);
    expect(third.decision.verdict).toBe("MATCH");
    expect(third.earlier).toBeUndefined();
  });
  it("a blank pill never comes out fine because the others match", async () => {
    const first = await snap(FIRST, [BLANK, ...good(5)]), second = await snap(MOVED, [BLANK, ...good(5)], first);
    for (const result of [first, second]) expect(result.decision.verdict).toBe("FACE_DOWN");
  });
});

describe("what the whole-photo look saw", () => {
  const BLUE: PillReading = { ...BLANK, colors: ["blue"], shape: "round" };
  const blueGood: PillReading = { ...GOOD, colors: ["blue"], shape: "round" };
  it.each([["the same print on a blue round pill", with4(blueGood)], ["a blank blue round pill", with4(BLUE)], ["six blue round pills", FIRST.map(() => BLUE)]])("%s, where the close-up read the label's print", async (_name, photo) => {
    const result = await snap(FIRST, with4(GOOD), undefined, { photo });
    expect(result.pills[3].result.verdict).toBe("UNSURE");
    expect(FINE).not.toContain(result.decision.verdict);
  });
  it.each([["a blank blue one", BLUE], ["a blue one with the right print", blueGood]])("%s, where the close-up was blank", async (_name, seen) => {
    const result = await snap(FIRST, with4(BLANK), undefined, { photo: with4(seen) });
    expect(FINE).not.toContain(result.decision.verdict);
    expect(FINE).not.toContain((await snap(MOVED, with4(BLANK), result)).decision.verdict);
  });
  it("a color it wasn't sure of can't make a pill red, but no pill is fine with it either", async () => {
    const result = await snap(FIRST, with4(GOOD), undefined, { photo: with4({ ...BLUE, colorConfidence: 0.49, shapeConfidence: 0.49 }) });
    expect(result.pills[3].result.verdict).toBe("UNSURE");
    expect(result.decision.verdict).toBe("UNSURE");
  });
  it.each([["a blank blue one", BLUE], ["a blank white one", BLANK], ["a poor look at another print", says(0.45, "I", "2")], ["a poor look at the right print", says(0.4, "93", "2263")]])("a pill with no number: %s", async (_name, reading) => {
    const result = await snap(FIRST, with4(GOOD), undefined, { stray: { reading, x: 0.5, y: 0.93 } });
    expect(result.decision).toMatchObject({ verdict: "UNSURE", title: "We may have missed a pill." });
  });
  it("a pill with no number is not fine, even when it plainly shows the label's print", async () => {
    expect((await snap(FIRST, with4(GOOD), undefined, { stray: { reading: GOOD, x: 0.5, y: 0.93 } })).decision).toMatchObject({ verdict: "UNSURE", title: "We couldn't count your pills for sure." });
  });
});

describe("what an earlier photo left open", () => {
  const decision = (verdict: BottleDecision["verdict"]): BottleDecision => ({ verdict, title: "t", instruction: "i", asks: [], flagged: [] } as unknown as BottleDecision);
  const VERDICTS: BottleDecision["verdict"][] = ["MATCH", "LOOKS_RIGHT", "MISMATCH", "WARNING", "FACE_DOWN", "UNSURE"];
  it.each(VERDICTS)("never makes %s greener", (verdict) => {
    expect(withEarlierPhoto(decision(verdict), { red: true, question: false, pills: 1 }, 9).decision.verdict).toBe("MISMATCH");
    const open = withEarlierPhoto(decision(verdict), { red: false, question: true, pills: 6 }, 5);
    expect(open.decision.verdict).toBe(FINE.includes(verdict) ? "UNSURE" : verdict);
    expect(open.earlier).not.toBeNull();
    expect(withEarlierPhoto(decision(verdict), null, 6).decision.verdict).toBe(verdict);
  });
  it.each([["one side of its print", says(0.9, "93")], ["the other side", says(0.9, "2263")], ["the right print, blurry", says(0.4, "93", "2263")], ["the right print and no color", { ...GOOD, colors: [], colorConfidence: 0 }], ["nothing", BLANK]])("one pill with %s beside five read ones is one unread pill", async (_name, odd) => {
    const seen = await snap(FIRST, with4(odd));
    expect(seen.pills[3].result.verdict).toBe("UNSURE"); expect(leftOpen(seen, ["93;2263"])).toMatchObject({ unread: true, blank: 1 }); expect(standsIn(seen)).toBe(true);
  });
  it("a photo in which every pill shows the same part holds nothing, and stands in for no unread pill either", async () => {
    const seen = await snap(FIRST, FIRST.map(() => says(0.9, "93"))), open = leftOpen(seen, ["93;2263"]);
    expect(seen.pills.every((p) => p.result.verdict === "UNSURE")).toBe(true); expect(open?.blank).toBeUndefined(); expect(standsIn(seen)).toBe(false);
  });
  it("is nothing for a clean earlier photo", async () => {
    expect(leftOpen(await snap(FIRST, with4(GOOD)), ["93;2263"])).toBeNull();
  });
});

describe("what a photo leaves open without the things the app saw no pill in", () => {
  const base = async () => snap(FIRST, with4(BLANK));
  it("is only there when there is such a thing, and never counts out a real unread pill", async () => {
    const seen = await base(); expect(leftOpen(seen, ["93;2263"])).toMatchObject({ blank: 1, pills: 6 }); expect(leftOpen(seen, ["93;2263"])).not.toHaveProperty("without");
    const thing = { ...seen, pills: seen.pills.map((p, i) => (i === 3 ? { ...p, noPill: true as const } : p)) }; expect(leftOpen(thing, ["93;2263"])).toMatchObject({ blank: 1, pills: 6, without: { blank: 0, pills: 5 } });
    const clumps: BottleClump[] = [{ kind: "touching", box: { x: 0.6, y: 0.8, width: 0.2, height: 0.1 }, relativeArea: 3, noPill: true }]; expect(leftOpen({ ...seen, clumps }, ["93;2263"])).toMatchObject({ blank: 3, pills: 6, without: { blank: 1, pills: 6 } });
  });
  it("an unread pill of an earlier photo stays in it", async () => {
    const seen = await base(), thing = { ...seen, pills: seen.pills.map((p, i) => (i === 3 ? { ...p, noPill: true as const } : p)) };
    expect(leftOpen({ ...thing, earlier: { red: false, question: false, unread: true, blank: 2, pills: 8 } }, ["93;2263"])).toEqual({ red: false, question: false, unread: true, blank: 2, pills: 8 });
    expect(leftOpen({ ...thing, earlier: { red: false, question: false, unread: true, blank: 1, pills: 6, without: { blank: 0, pills: 5 } } }, ["93;2263"])).toMatchObject({ blank: 1, without: { blank: 0, pills: 5 } });
  });
  it("nothing is \"no pill\" once each of two photos has a pill somebody saw and a thing nobody did: they may have changed places", async () => {
    const seen = await base(), thing: BottleResult = { ...seen, clumps: [{ kind: "touching", box: { x: 0.6, y: 0.8, width: 0.2, height: 0.1 }, relativeArea: 1, noPill: true }] }; // One unread pill, and a packet.
    const open = leftOpen(thing, ["93;2263"])!; expect(open).toMatchObject({ blank: 2, without: { blank: 1 } });
    const next = leftOpen({ ...thing, earlier: open }, ["93;2263"]); expect(next).toMatchObject({ blank: 2 }); expect(next).not.toHaveProperty("without");
    const decision = { verdict: "UNSURE", title: "", instruction: "", asks: [] } as unknown as BottleDecision;
    const both = withOtherPhotos({ decision, earlier: open }, [open], 6).earlier; expect(both).toMatchObject({ blank: 2 }); expect(both).not.toHaveProperty("without");
    const packet = { ...open, blank: 1, without: { blank: 0, pills: 5 } }; expect(withOtherPhotos({ decision, earlier: open }, [packet], 6).earlier).toMatchObject({ blank: 2, without: { blank: 1 } });
  });
});

describe("piles", () => {
  const listedPill = (x: number, sides: string[]): AiPillGroupReading["pills"][number] => ({ center: { x, y: 0.5 }, box: { x: x - 0.1, y: 0.4, width: 0.2, height: 0.2 }, imprintSides: sides, imprintConfidence: 0.9,
    colors: ["white"], colorConfidence: 0.9, shape: "oval", shapeConfidence: 0.9, scored: false, photoProblems: [] } as unknown as AiPillGroupReading["pills"][number]);
  it("a pill the pile reader lists but we can't place still counts as not read", () => {
    const group = { pills: [listedPill(0.5, ["93", "2263"]), listedPill(0.52, ["I", "9"])], pileCount: 1, countConfidence: 0.9, somePillsMayBeHidden: false } as AiPillGroupReading;
    const { pile } = pilePills(group, 0, { x: 0.2, y: 0.2, width: 0.4, height: 0.4 }, []);
    expect(pile.count).toBeGreaterThan(pile.read);
  });
  it.each([["six pills in two piles", 3, 0], ["nothing it can place", 0, 0], ["one pill in each", 1, 2]])("a photo of nothing but touching regions, where the whole-photo look sees %s", async (_name, each, pills) => {
    const image = await layout(FIRST.map((s) => ({ ...s, rx: 60, ry: 33 })), { gradient: true }), base = await segmentBottle(image);
    const clumps: BottleClump[] = [0.1, 0.6].map((x) => ({ kind: "touching", box: { x, y: 0.3, width: 0.25, height: 0.25 }, relativeArea: 1 }));
    const prepared = { ...base, boxes: [], crops: [], outlines: [], features: [], clumps, clumpCrops: [base.crops[0], base.crops[1]], clumpOutlines: [null, null] };
    const readPhoto = async (): Promise<AiPhotoReading> => ({ pills: clumps.flatMap(({ box }) => Array.from({ length: each }, (_, i) => asPhoto(GOOD, box.x + 0.06 + i * 0.06, box.y + 0.12))) });
    const result = await runBottleCheck({ mediaType: "image/jpeg", base64: "" }, image, async () => {}, () => {}, { label: LABEL, checkAnyway: true, prepared, readPill: async () => structuredClone(GOOD), readPhoto, readFlags: async () => allMatch((await readPhoto()).pills) });
    expect(result?.pills ?? []).toHaveLength(pills);
    if (!pills) expect(FINE).not.toContain(result?.decision.verdict);
  });
});

describe("a foreign print seen on or beside touching pills", () => {
  const entry = (reading: PillReading, x: number): AiPillGroupReading["pills"][number] => ({ center: { x, y: 0.5 }, box: { x: x - 0.05, y: 0.4, width: 0.1, height: 0.2 }, partlyHidden: false, form: "tablet", imprintSides: reading.imprintSides, imprintConfidence: reading.imprintConfidence,
    colors: reading.colors, colorConfidence: 0.9, shape: "oval", shapeConfidence: 0.9, photoProblems: [] } as unknown as AiPillGroupReading["pills"][number]);
  /** Between the two rows, close enough that its padded crop shows the bottom edge of pill 2. */
  const PILE = { x: 0.4, y: 0.36, width: 0.3, height: 0.22 };
  /** Six separate pills and one touching region with two pills in it. */
  async function withPile(options: { look?: PillReading; looks?: PillReading[]; group?: AiPillGroupReading["pills"]; count?: number; area?: number }): Promise<BottleResult> {
    const image = await layout(FIRST.map((s) => ({ ...s, rx: 60, ry: 33 })), { gradient: true }), base = await segmentBottle(image), box = PILE;
    const prepared = { ...base, clumps: [{ kind: "touching", box, relativeArea: options.area ?? 2 } as BottleClump], clumpCrops: [base.crops[0]], clumpOutlines: [null] };
    const { width, height } = base.image, looks = [...FIRST.map((s) => asPhoto(GOOD, s.cx / width, s.cy / height)), ...(options.looks ?? (options.look ? [options.look] : [])).map((r, i, all) => asPhoto(r, box.x + (box.width * (i + 1)) / (all.length + 1), box.y + box.height / 2))];
    const result = await runBottleCheck({ mediaType: "image/jpeg", base64: "" }, image, async () => {}, () => {}, { label: LABEL, checkAnyway: true, prepared, readPill: async () => structuredClone(GOOD), readPhoto: async () => ({ pills: looks }), readFlags: async () => allMatch(looks),
      readPillGroup: async () => ({ pills: options.group ?? [entry(GOOD, 0.4), entry(GOOD, 0.6)], pileCount: options.count ?? 2, countConfidence: 0.95, somePillsMayBeHidden: false }) });
    if (!result) throw new Error("No result");
    return result;
  }
  it("a clean pile is not fine: nobody saw each pill by itself", async () => {
    expect((await withPile({})).decision.verdict).toBe("UNSURE");
  });
  it("the whole-photo look reads another medicine in the pile", async () => {
    const result = await withPile({ look: WRONG });
    expect(result.strayPrint).toBe(true);
    expect(FINE).not.toContain(result.decision.verdict);
  });
  it.each([["both", [0, 1]], ["one", [1]]])("the whole-photo look sees %s of two pile pills in another color and shape", async (_name, odd) => {
    const looks = [0, 1].map((i): PillReading => (odd.includes(i) ? { ...GOOD, colors: ["blue"], shape: "round" } : GOOD));
    expect(FINE).not.toContain((await withPile({ looks })).decision.verdict);
  });
  it.each([["the region is two pills in size", 2, undefined], ["the look sees two pills there", 1.35, [GOOD, GOOD]], ["the region is three pills in size and two are listed", 3, undefined]])("the pile reader counts too few: %s", async (_name, area, looks) => {
    const two = area === 3, group = two ? undefined : [entry(GOOD, 0.4)];
    const result = await withPile({ area, looks, group, count: two ? 2 : 1 });
    expect(FINE).not.toContain(result.decision.verdict);
    expect(result.decision.next).toBe("pour_again");
  });
  it("the pile reader reads another medicine on a pill that already has a number", async () => {
    // The padded crop reaches a neighbour, so this reading is about a pill the close-ups called fine.
    const crop = pileCropBox(PILE), onPill2 = { x: (0.41 - crop.x) / crop.width, y: (0.33 - crop.y) / crop.height };
    const result = await withPile({ group: [entry(GOOD, 0.4), entry(GOOD, 0.6), { ...entry(WRONG, onPill2.x), center: onPill2 }] });
    expect(FINE).not.toContain(result.decision.verdict);
  });
  it("hands back every reading it does not number", () => {
    const { pills, dropped } = pilePills({ pills: [entry(GOOD, 0.4), entry(WRONG, 0.4)], pileCount: 2, countConfidence: 0.9, somePillsMayBeHidden: false } as AiPillGroupReading, 0, { x: 0.2, y: 0.2, width: 0.4, height: 0.4 }, []);
    expect(pills).toHaveLength(1);
    expect(dropped.map((p) => p.imprintSides)).toEqual([["G", "12"]]);
  });
});

describe("a print of one or two characters, or only a strength", () => {
  const pill = (imprintRaw: string, sides: string[], title: string): BottlePill => ({ number: 1, box: { x: 0, y: 0, width: 0.1, height: 0.1 }, result: { verdict: "MATCH", reasons: [], label: { ...LABEL, strength: "200 mg" },
    pill: says(0.9, ...sides), matchedProduct: { ...amoxicillin, title, imprintRaw, imprintTokens: imprintRaw.split(";") }, features: [], evidence: [] } } as unknown as BottlePill);
  const after = (p: BottlePill): string => withoutMakerOnlyMatches([p])[0].result.verdict;
  it.each([["L;1", ["L1"], "UNSURE"], ["L1", ["L", "1"], "UNSURE"], ["200", ["200"], "UNSURE"], ["L;1", ["L", "1"], "MATCH"], ["L;1", ["1", "L"], "MATCH"], ["L484", ["L484"], "MATCH"]])("%s read as %j is %s", (raw, sides, verdict) => {
    expect(after(pill(raw, sides, "medicine 200 MG Oral Tablet"))).toBe(verdict);
  });
});
