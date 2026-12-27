// Five ways a pill could still look fine although some look had spoken against it (break-in round of Dec 26). Each test here
// failed before its fix. The readings and answers are made up; the FDA records are real recorded ones. The odd pill is number 4 of 6.
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiUnavailableError, type ReadOptions } from "@/lib/ai/client";
import { cleanPillReading } from "@/lib/ai/clean-pill";
import { parseFlags, parsePhotoReading } from "@/lib/ai/salvage";
import type { AiFlags, AiPhotoReading } from "@/lib/ai/schemas";
import type { DrugGroup } from "@/lib/fda/rxnav";
import type { Product } from "@/lib/fda/types";
import type { PillReading } from "@/lib/verdict-engine";
import recorded from "./__fixtures__/real-readings.json";
import { bottleDisplayState } from "./display";
import { segmentBottle } from "./segment";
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
const { getBottleResult, saveBottleResult } = await import("@/lib/result-store");
const real = (await import("@/lib/fda/__fixtures__/real-demo.json")).default as unknown as { products: Record<string, Product | null>; groups: Record<string, DrugGroup> };
const amoxicillin = Object.values(real.products).find((p) => p?.imprintRaw === "93;2263")!;
const makers = Object.values(real.groups).find((g) => g.products.some((p) => p.productCode === amoxicillin.productCode))!;

const PILLS = 6, ODD = 3;
const LABEL = { ndc: "0093-2263-01", drugName: "Amoxicillin", strength: "500 mg", form: "tablet" };
const says = (imprintConfidence: number, ...imprintSides: string[]): PillReading => ({ ...structuredClone(recorded.g12 as PillReading), imprintSides, imprintConfidence });
const spot = (i: number): { cx: number; cy: number } => ({ cx: 160 + (i % 3) * 330, cy: 300 + Math.floor(i / 3) * 360 });
const all = (reading: PillReading): PillReading[] => Array<PillReading>(PILLS).fill(reading);
const oneOdd = (rest: PillReading, odd: PillReading): PillReading[] => all(rest).map((r, i) => (i === ODD ? odd : r));
const GOOD = says(0.9, "93", "2263"), BLANK = says(0.9);

type Answer = AiFlags["pills"][number]["answer"];
type Said = { answer: Answer; print?: string };
type Entry = Record<string, unknown>;
/** Changes the raw answer, as the AI would have sent it, before it is read. */
type Spoil = (entries: Entry[]) => unknown[];
type Looks = { again?: PillReading; spoilFlags?: Spoil; spoilPhoto?: Spoil; morePhoto?: AiPhotoReading["pills"]; onlyMore?: boolean; close: PillReading[]; photo?: PillReading[]; flags: Said[] | Error; extra?: AiFlags["pills"]; label?: typeof LABEL; previous?: BottleResult };
const no: Said = { answer: "does_not_match" }, yes: Said = { answer: "matches" };
const flagged = (...which: number[]): Said[] => Array.from({ length: PILLS }, (_, i) => (which.includes(i) ? no : yes));
/** Every test looks at the same photo, so it is drawn, and its pills are found, only once. */
let drawn: ReturnType<typeof draw> | undefined;
const scene = () => (drawn ??= draw());
async function draw() {
  const image = await layout(Array.from({ length: PILLS }, (_, i) => ({ ...spot(i), rx: 60, ry: 33 })), { gradient: true }), prepared = await segmentBottle(image);
  const { width = 1, height = 1 } = await sharp(image).metadata();
  return { image, prepared, at: (i: number) => ({ x: spot(i).cx / width, y: spot(i).cy / height }) };
}
async function check({ close, photo = close, flags, extra = [], label = LABEL, previous, spoilFlags = (e) => e, spoilPhoto = (e) => e, morePhoto = [], onlyMore = false, again }: Looks): Promise<BottleResult> {
  const { image, prepared, at } = await scene();
  let next = 0;
  const readPill = async (_image: unknown, options: ReadOptions): Promise<PillReading> => {
    if (options.maxRetries !== 0) return structuredClone(close[next++ % close.length]);
    if (again) return structuredClone(again);
    throw new Error("The extra look failed");
  };
  const seen = [...(onlyMore ? [] : photo.map((r, i) => ({ ...at(i), imprintSides: r.imprintSides, imprintConfidence: r.imprintConfidence, colors: r.colors, colorConfidence: r.colorConfidence, shape: r.shape ?? "", shapeConfidence: r.shapeConfidence }))), ...morePhoto];
  const readPhoto = async (): Promise<AiPhotoReading> => parsePhotoReading({ pills: spoilPhoto(structuredClone(seen)) });
  const readFlags = async (): Promise<AiFlags> => {
    if (flags instanceof Error) throw flags;
    return parseFlags({ pills: spoilFlags([...flags.map((f, i) => ({ ...at(i), print: f.print ?? "", answer: f.answer })), ...extra]) });
  };
  const dependencies = { label, checkAnyway: true, prepared: { ...prepared, clumps: structuredClone(prepared.clumps) }, readPill, readPhoto, readFlags };
  const result = previous ? await runBottleFollowUp(previous, image, async () => {}, () => {}, dependencies)
    : await runBottleCheck({ mediaType: "image/jpeg", base64: "" }, image, async () => {}, () => {}, dependencies);
  if (!result) throw new Error("No result");
  return result;
}
const verdicts = (r: BottleResult): string[] => r.pills.map((p) => p.result.verdict);
const states = (r: BottleResult): string[] => r.pills.map((p) => bottleDisplayState(p));
const FINE = ["MATCH", "LOOKS_RIGHT"], FINE_STATES = ["match", "looksLike"];
beforeEach(() => { fda.product = amoxicillin; fda.group = makers; });

const saved = async (r: BottleResult): Promise<BottleResult> => (await getBottleResult(await saveBottleResult(r)))!.result;
/** A close-up as the reader really gives it: cleaned first. */
const toPill = (side: string): PillReading => cleanPillReading(says(0.9, side)) as PillReading;
const flip = (r: BottleResult, ...asks: number[]): BottleResult => ({ ...r, decision: { ...r.decision, asks, next: "flip" } });
const pour = (r: BottleResult): BottleResult => ({ ...r, decision: { ...r.decision, asks: [], next: "pour_again" } });
const flagOn = (said: Said, ...which: number[]): Said[] => flagged().map((f, i) => (which.includes(i) ? said : f));
const notFine = (r: BottleResult, pill = ODD): void => { expect(FINE).not.toContain(r.decision.verdict); expect(FINE_STATES).not.toContain(states(r)[pill]); };
const OTHER = "IP 465";

describe("the pours these tests start from", () => {
  it("come out fine when everything speaks for every pill, and a blank pill asks to be flipped", async () => {
    expect((await check({ close: all(GOOD), flags: flagged() })).decision.verdict).toBe("MATCH");
    const blank = await check({ close: oneOdd(GOOD, BLANK), flags: flagged() });
    expect(blank.decision).toMatchObject({ verdict: "FACE_DOWN", asks: [ODD + 1] });
  });
});

describe("gap 1: a pill held at can't tell because the AI picked it out", () => {
  it.each([["with its print read well", all(GOOD), [ODD]], ["as one of three alike", all(GOOD).map((r, i) => (i % 2 ? BLANK : r)), [1, 3, 5]]])("never comes out fine in a later photo, %s", async (_name, close, which) => {
    const first = await saved(await check({ close, flags: flagged(...which) }));
    expect(verdicts(first)[ODD]).toBe("UNSURE");
    for (const previous of [flip(first, ODD + 1), flip(first, 1), pour(first)]) for (const flags of [flagged(), new Error("down")]) {
      const second = await saved(await check({ close: all(GOOD), flags, previous })), third = await check({ close: all(GOOD), flags, previous: second });
      for (const later of [second, third]) expect(FINE).not.toContain(later.decision.verdict);
      if (second.followUp?.mode === "reread") notFine(second);
    }
  });
});

describe("gap 2: another medicine's print in the AI's answer, without 'doesn't match'", () => {
  it.each([["cant_tell", BLANK], ["matches", BLANK], ["cant_tell", GOOD], ["matches", GOOD]] as const)("%s keeps the pill from being fine", async (answer, close) => {
    const first = await check({ close: oneOdd(GOOD, close), flags: flagOn({ answer, print: OTHER }, ODD) });
    notFine(first);
    notFine(await check({ close: all(GOOD), flags: flagged(), previous: flip(await saved(first), ODD + 1) }));
  });
  it("a print one slip from the label's keeps a pill from being fine, blank or not", async () => {
    const flags = flagOn({ answer: "matches", print: "93 2283" }, ODD);
    notFine(await check({ close: oneOdd(GOOD, BLANK), flags }));
    notFine(await check({ close: all(GOOD), flags }));
  });
  it("words about the pill are not a print", async () => {
    for (const print of ["none", "blank", "unreadable", "93 logo", "score line"]) expect((await check({ close: oneOdd(GOOD, BLANK), flags: flagOn({ answer: "cant_tell", print }, ODD) })).decision.verdict).toBe("FACE_DOWN");
  });
  it("never softens a red", async () => {
    expect(verdicts(await check({ close: oneOdd(GOOD, says(0.95, "IP", "204")), flags: flagOn({ answer: "cant_tell", print: OTHER }, ODD) }))[ODD]).toBe("MISMATCH");
  });
});

describe("gap 3: one badly formed entry", () => {
  const spoiled: [string, Spoil][] = [
    ["a missing print", (e) => e.map((p, i) => (i === 0 ? { ...p, print: null } : p))],
    ["an answer word we don't know", (e) => e.map((p, i) => (i === 0 ? { ...p, answer: "maybe" } : p))],
    ["no point", (e) => e.map((p, i) => (i === 0 ? { ...p, x: null, y: "?" } : p))],
    ["not an entry at all", (e) => ["pill one", ...e.slice(1)]],
    ["far too many entries", (e) => [...Array.from({ length: 60 }, () => ({ x: 0.1, y: 0.1, print: "", answer: "matches" })), ...e]],
  ];
  const tooMany: typeof spoiled[number][1] = (e) => [...Array.from({ length: 300 }, () => ({ x: 0.1, y: 0.1, print: "", answer: "matches" })), ...e];
  it.each(spoiled)("%s: the flag on another pill still counts", async (_name, spoilFlags) => {
    const result = await check({ close: oneOdd(GOOD, BLANK), flags: flagged(ODD), spoilFlags });
    expect(states(result)[ODD]).toBe("mismatch");
  });
  it.each([["an answer word we don't know", spoiled[1][1]], ["not an entry at all", spoiled[3][1]], ["far more than can be on a photo", tooMany]])("%s, and no flag: a blank pill is not called the same as the rest", async (_name, spoilFlags) => {
    notFine(await check({ close: oneOdd(GOOD, BLANK), flags: flagged(), spoilFlags }));
  });
  it("a flag whose point is lost still keeps the bottle from being called fine", async () => {
    expect(FINE).not.toContain((await check({ close: all(GOOD), flags: flagged(ODD), spoilFlags: (e) => e.map((p, i) => (i === ODD ? { ...p, x: null } : p)) })).decision.verdict);
  });
  it("a flag at the end of a list far too long still keeps the bottle from being called fine", async () => {
    expect(FINE).not.toContain((await check({ close: all(GOOD), flags: flagged(ODD), spoilFlags: tooMany })).decision.verdict);
  });
  it.each([["the whole answer is lost", new Error("down")], ["the answer is empty", []]])("a blank pill is not called the same as the rest when %s", async (_name, flags) => {
    notFine(await check({ close: oneOdd(GOOD, BLANK), flags }));
  });
  it("a pill the AI left out of its answer is not called the same as the rest", async () => {
    notFine(await check({ close: oneOdd(GOOD, BLANK), flags: flagged(), spoilFlags: (e) => e.filter((_, i) => i !== ODD) }));
  });
  it("nor one the look at the whole photo gave no answer for", async () => {
    notFine(await check({ close: oneOdd(GOOD, BLANK), flags: flagged(), spoilPhoto: (e) => e.filter((_, i) => i !== ODD) }));
  });
  const other = oneOdd(GOOD, says(0.9, OTHER));
  it.each<[string, Spoil]>([
    ["a null sureness", (e) => e.map((p, i) => (i === 0 ? { ...p, imprintConfidence: null } : p))],
    ["no print list", (e) => e.map((p, i) => (i === 0 ? { ...p, imprintSides: null } : p))],
    ["a color we don't know", (e) => e.map((p, i) => (i === 0 ? { ...p, colors: ["plaid"], shape: null } : p))],
    ["no point", (e) => e.map((p, i) => (i === 0 ? { ...p, x: null } : p))],
    ["not an entry at all", (e) => [null, ...e.slice(1)]],
    ["far too many entries", (e) => [...Array.from({ length: 60 }, () => ({ ...e[0], imprintSides: [], x: 0.1, y: 0.1 })), ...e]],
  ])("in the look at the whole photo, %s: another medicine's print on another pill still counts", async (_name, spoilPhoto) => {
    notFine(await check({ close: oneOdd(GOOD, BLANK), photo: other, flags: flagged(), spoilPhoto }));
    expect((await check({ close: oneOdd(GOOD, BLANK), photo: other, flags: flagged(), spoilPhoto })).pills[ODD].openPrint).toBe(true);
  });
  it("an answer that is no list at all is still a failed one", () => {
    for (const bad of [null, "x", {}, { pills: "x" }, { pills: null }]) { expect(() => parseFlags(bad)).toThrow(); expect(() => parsePhotoReading(bad)).toThrow(); }
  });
});

describe("gap 4: a wrong print in a follow-up photo on a pill that isn't read close up again", () => {
  it("is remembered, so the next photo can't call the pill the same as the rest", async () => {
    const unread = says(0.2, "9"), hidden = 1;
    const first = await saved(await check({ close: all(GOOD).map((r, i) => (i === hidden ? unread : r)), photo: all(GOOD).map((r, i) => (i === hidden ? BLANK : r)), flags: flagged() }));
    const second = await saved(await check({ close: [unread], photo: oneOdd(GOOD, says(0.9, OTHER)).map((r, i) => (i === hidden ? BLANK : r)), flags: flagged(), previous: flip(first, hidden + 1) }));
    expect(second.pills[ODD].carried).toBe(true);
    expect(second.pills[ODD].openPrint).toBe(true);
    const third = await check({ close: [GOOD, GOOD, GOOD, BLANK, GOOD, GOOD], photo: oneOdd(GOOD, BLANK), flags: flagged(), previous: pour(second) });
    expect(FINE).not.toContain(third.decision.verdict);
  });
});

describe("gap 5: a print where no pill has a number", () => {
  const looseLook = (...imprintSides: string[]): AiPhotoReading["pills"] => [{ x: 0.02, y: 0.98, imprintSides, imprintConfidence: 0.95, colors: ["white"], colorConfidence: 0.9, shape: "oval", shapeConfidence: 0.9 }];
  // Another maker's print of the same medicine: on the list, but on none of the pills in this photo.
  const listedElsewhere = makers.products.map((p) => p.imprintRaw ?? "").find((raw) => raw && !/93|2263/.test(raw))!;
  it("that is on none of the pills we matched is not let go because another maker uses it", async () => {
    for (const sides of [listedElsewhere.split(";"), [listedElsewhere.split(";")[0]], [OTHER]]) for (const onlyMore of [true, false])
      expect(FINE, `${sides} ${onlyMore}`).not.toContain((await check({ close: all(GOOD), flags: flagged(), morePhoto: looseLook(...sides), onlyMore })).decision.verdict);
  });
  it.each(["cant_tell", "matches"] as const)("in a '%s' answer on no numbered pill keeps the bottle from being called fine", async (answer) => {
    expect(FINE).not.toContain((await check({ close: all(GOOD), flags: flagged(), extra: [{ x: 0.97, y: 0.97, print: OTHER, answer }] })).decision.verdict);
  });
  it("also when the AI's points land on no pill at all", async () => {
    const away: Spoil = (e) => e.map((p) => ({ ...p, x: 0.99, y: 0.99 }));
    expect(FINE).not.toContain((await check({ close: all(GOOD), flags: flagOn({ answer: "cant_tell", print: OTHER }, ODD), spoilFlags: away })).decision.verdict);
  });
  it("a blank pill then doesn't wear 'looks the same' either", async () => {
    const result = await check({ close: oneOdd(GOOD, BLANK), flags: flagged(), extra: [{ x: 0.97, y: 0.97, print: "", answer: "does_not_match" }] });
    notFine(result);
  });
});

it("a pill that was red by a flag says that first in the next photo", async () => {
  const first = await check({ close: oneOdd(GOOD, BLANK), flags: flagged(ODD) }), second = await check({ close: all(GOOD), flags: flagged(), previous: flip(first, ODD + 1) });
  expect(second.pills[ODD].result.verdict).toBe("MISMATCH");
  expect(second.pills[ODD].result.reasons[0]).toMatch(/earlier photo/i);
});

// Found by the next break-in round, on the build with the fixes above. Each of these failed first too.
const on = (which: number, change: (p: Entry) => unknown): Spoil => (e) => e.map((p, i) => (i === which ? change(p) : p));
const withPrint = (...imprintSides: unknown[]) => (p: Entry): Entry => ({ ...p, imprintSides, imprintConfidence: 0.95 });

describe("an answer in words we didn't ask for", () => {
  it.each(["does_not_match.", "Does not match", "doesn't match", "mismatch", "not a match", "no", "matches? no, another pill", { verdict: "does_not_match" }, ["does_not_match"], 0, false])("%j is never read as fine", async (answer) => {
    for (const close of [all(GOOD), oneOdd(GOOD, BLANK)]) notFine(await check({ close, flags: flagged(), spoilFlags: on(ODD, (p) => ({ ...p, answer })) }));
  });
  it("an entry that is only a sentence keeps the bottle from being called fine", async () => {
    expect(FINE).not.toContain((await check({ close: all(GOOD), flags: flagged(), spoilFlags: on(ODD, () => "pill 4: TEVA 5728, does_not_match") })).decision.verdict);
  });
  it("our own three words still work, however they are written", async () => {
    for (const [answer, verdict] of [["matches", "MATCH"], ["Matches.", "MATCH"], ["can't tell", "UNSURE"], ["CANT_TELL", "UNSURE"]]) expect((await check({ close: all(GOOD), flags: flagged(), spoilFlags: on(ODD, (p) => ({ ...p, answer })) })).decision.verdict, answer).toBe(verdict);
  });
});

describe("a value of the wrong kind", () => {
  it.each(["0.95", 95, "95%", "high", null, { value: 0.95 }])("sureness %j beside another medicine's print still counts", async (imprintConfidence) => {
    notFine(await check({ close: all(GOOD), flags: flagged(), spoilPhoto: on(ODD, (p) => ({ ...withPrint(OTHER)(p), imprintConfidence })) }));
  });
  it.each([[[["IP", "465"]]], [{ text: "IP 465" }], [["IP"], { side: ["465"] }]])("a print inside another list or object is still read: %j", async (...sides) => {
    for (const close of [all(GOOD), oneOdd(GOOD, BLANK)]) notFine(await check({ close, flags: flagged(), spoilPhoto: on(ODD, withPrint(...sides)) }));
    notFine(await check({ close: oneOdd(GOOD, BLANK), flags: flagged(), spoilFlags: on(ODD, (p) => ({ ...p, print: sides })) }));
  });
  it("a color given as one word, or a sureness as text, still speaks against the pill", async () => {
    const photo = parsePhotoReading({ pills: [{ x: 0.5, y: 0.5, imprintSides: [], imprintConfidence: "0.4", colors: "yellow", colorConfidence: "0.95", shape: "oval", shapeConfidence: 90 }] });
    expect(photo.pills[0]).toMatchObject({ colors: ["yellow"], colorConfidence: 0.95, shapeConfidence: 0.9, imprintConfidence: 0.4 });
    expect(photo.lost).toBeUndefined();
  });
  it("something we can't read at all is said to be lost, and then no bottle is fine", async () => {
    for (const spoil of [{ shape: { a: 1 } }, { colorConfidence: "very" }, { colors: 7 }, { note: "this one is TEVA" }]) {
      expect(FINE, JSON.stringify(spoil)).not.toContain((await check({ close: all(GOOD), flags: flagged(), spoilPhoto: on(ODD, (p) => ({ ...p, ...spoil })) })).decision.verdict);
    }
    expect(FINE).not.toContain((await check({ close: all(GOOD), flags: flagged(), spoilFlags: on(ODD, (p) => ({ ...p, note: "this one is TEVA" })) })).decision.verdict);
  });
});

describe("a long print", () => {
  const LONG = ["93", "2263", "93", "2263", "TEVA 5728"];
  it("keeps every side", () => {
    expect(cleanPillReading({ imprintSides: LONG, imprintConfidence: 0.95 })).toMatchObject({ imprintSides: LONG });
    expect(cleanPillReading({ imprintSides: ["93 2263 ".repeat(8) + "TEVA"], imprintConfidence: 0.95 })).toMatchObject({ imprintSides: [expect.stringContaining("TEVA")] });
    expect(parsePhotoReading({ pills: [{ x: 0.5, y: 0.5, imprintSides: LONG, imprintConfidence: 0.9, colors: [], colorConfidence: 0, shape: "", shapeConfidence: 0 }] }).pills[0].imprintSides).toEqual(LONG);
    expect(parseFlags({ pills: [{ x: 0.5, y: 0.5, print: "93 2263 ".repeat(20) + "TEVA", answer: "matches" }] }).pills[0].print).toContain("TEVA");
  });
  it("with another medicine's print at the end is not fine", async () => {
    notFine(await check({ close: all(GOOD), flags: flagged(), spoilPhoto: on(ODD, withPrint(...LONG)) }));
    notFine(await check({ close: oneOdd(GOOD, says(0.9, ...LONG)), photo: all(GOOD), flags: flagged() }));
  });
});

describe("words and marks around another medicine's print", () => {
  it.each(["5728 score line", "TEVA logo", "ＴＥＶＡ", "TEVA symbol", "Ω", "93 (teva)", "2263 [teva]"])("'%s' in the AI's answer keeps a blank pill from being fine", async (print) => {
    notFine(await check({ close: oneOdd(GOOD, BLANK), flags: flagOn({ answer: "matches", print }, ODD) }));
  });
  it.each(["93 (teva)", "93 2263 (ip)", "９３ ＴＥＶＡ"])("'%s' in the close-up is not the label's print", async (side) => {
    notFine(await check({ close: oneOdd(GOOD, toPill(side)), photo: oneOdd(GOOD, BLANK), flags: flagged() }));
  });
  it("a reader's own words about the pill still are not a print", async () => {
    for (const side of ["93 (partly obscured)", "93 (logo)", "93 (faint)", "93 (blank, scored)"]) {
      const result = await check({ close: oneOdd(says(0.95, "93", "2263"), says(0.95, side, "2263")), photo: all(says(0.95, "93", "2263")), flags: flagged() });
      expect(result.decision.verdict, side).toBe("MATCH");
    }
    for (const print of ["93 logo", "93 2263 score line"]) expect((await check({ close: all(GOOD), flags: flagOn({ answer: "matches", print }, ODD) })).decision.verdict, print).toBe("MATCH");
  });
});

describe("a faint look at another medicine's print", () => {
  it.each([0, 0.2, 0.4])("in the whole photo, at sureness %d, keeps the pill at can't tell", async (sure) => {
    notFine(await check({ close: all(GOOD), photo: oneOdd(GOOD, says(sure, "IP", "465")), flags: flagged() }));
  });
});

// Found by break-in round 2. Each failed first.
describe("a mark that isn't a word or a number", () => {
  it.each(["M logo", "M logo 93", "m symbol", "crescent logo", "logo: triangle with circle symbol", "★", "Ⓜ", "→", "♥ 93"])("'%s' in either look at the whole photo keeps a blank pill from being fine", async (print) => {
    notFine(await check({ close: oneOdd(GOOD, BLANK), flags: flagOn({ answer: "cant_tell", print }, ODD) }));
    notFine(await check({ close: oneOdd(GOOD, BLANK), flags: flagged(), spoilPhoto: on(ODD, withPrint(print)) }));
  });
  it.each(["M logo", "★", "♥"])("'%s' beside a pill we read ourselves is not let go either", async (print) => {
    notFine(await check({ close: all(GOOD), flags: flagOn({ answer: "cant_tell", print }, ODD) }));
  });
  it.each([["★"], ["★", "93"], ["93 ♥"], ["Ⓜ"]])("%j in the close-up is not a blank side or part of the label's print", async (...sides) => {
    for (const photo of [all(GOOD), oneOdd(GOOD, BLANK)]) notFine(await check({ close: oneOdd(GOOD, says(0.9, ...sides)), photo, flags: flagged() }));
  });
  it("a trade mark sign or a drawn line is no print", async () => {
    for (const print of ["93 2263 ®", "93 │ 2263", "93™"]) expect((await check({ close: all(GOOD), flags: flagOn({ answer: "matches", print }, ODD) })).decision.verdict, print).toBe("MATCH");
  });
});

describe("another medicine's print in the enlarged second close-up", () => {
  it.each([{}, { multiplePills: true }, { pillVisible: false }])("counts, also with %j beside it", async (beside) => {
    notFine(await check({ close: oneOdd(GOOD, BLANK), photo: all(GOOD), flags: flagged(), again: { ...says(0.95, "TEVA", "5728"), ...beside } }));
  });
});

describe("a print that differs from the label's in more than one place, or in more than one look", () => {
  it.each(["923 226", "13 263", "83 2283", "2263 2283"])("'%s' is no single slip, although we read the label's print ourselves", async (print) => {
    notFine(await check({ close: all(GOOD), flags: flagOn({ answer: "cant_tell", print }, ODD) }));
  });
  it("the same slip in both looks is no slip", async () => {
    notFine(await check({ close: all(GOOD), photo: oneOdd(GOOD, says(0.45, "93", "2283")), flags: flagOn({ answer: "matches", print: "93 2283" }, ODD) }));
  });
  it("the label's print or a piece of it is no slip; one slip in one look is no proof", async () => {
    for (const print of ["2263", "93 2263", "93"]) expect((await check({ close: all(GOOD), flags: flagOn({ answer: "matches", print }, ODD) })).decision.verdict, print).toBe("MATCH");
    for (const print of ["93 2283", "93 226", "98 2263", "932283", "E6 2263", "93 93 2263"]) notFine(await check({ close: all(GOOD), flags: flagOn({ answer: "matches", print }, ODD) }));
  });
  it("the same slip on several pills is another print, not a slip", async () => {
    for (const which of [[0, 1, 2, 3, 4, 5], [2, ODD]]) notFine(await check({ close: all(GOOD), flags: flagged().map((f, i) => (which.includes(i) ? { answer: "cant_tell", print: "93 2283" } : f)) }));
    notFine(await check({ close: all(GOOD), photo: oneOdd(GOOD, says(0.45, "93", "2283")), flags: flagOn({ answer: "matches", print: "98 2263" }, 1) }));
  });
  it("blank pills beside them don't look the same as the rest either", async () => {
    notFine(await check({ close: all(GOOD).map((g, i) => (i < 3 ? g : BLANK)), flags: flagged().map(() => ({ answer: "matches", print: "93 2283" })) }));
  });
});

describe("a check that stops half-way after it read something wrong", () => {
  const stop = async (close: PillReading[], photo: PillReading[] = close, flags: Said[] = flagged()) => {
    const { image, prepared, at } = await scene(); let doubts = 0, next = 0;
    // The check stops once both questions about the whole photo are on their way, never before.
    let asked = () => {}; const bothAsked = new Promise<void>((done) => { let left = 2; asked = () => { if (!--left) done(); }; });
    const seen = photo.map((r, i) => ({ ...at(i), imprintSides: r.imprintSides, imprintConfidence: r.imprintConfidence, colors: r.colors, colorConfidence: r.colorConfidence, shape: r.shape ?? "", shapeConfidence: r.shapeConfidence }));
    await expect(runBottleCheck({ mediaType: "image/jpeg", base64: "" }, image, async () => {}, () => {}, { label: LABEL, checkAnyway: true, prepared: { ...prepared, clumps: structuredClone(prepared.clumps) }, onDoubt: () => { doubts++; },
      readPill: async () => { if (next === PILLS - 1) { await bothAsked; throw new AiUnavailableError(); } return structuredClone(close[next++]); },
      readPhoto: async () => { asked(); return parsePhotoReading({ pills: seen }); }, readFlags: async () => { asked(); return parseFlags({ pills: flags.map((f, i) => ({ ...at(i), print: f.print ?? "", answer: f.answer })) }); } })).rejects.toThrow();
    return doubts > 0;
  };
  it("says so, whichever look read it", async () => {
    const TEVA = says(0.9, "TEVA", "5728");
    expect(await stop(oneOdd(GOOD, TEVA))).toBe(true);
    expect(await stop(all(GOOD), oneOdd(GOOD, TEVA))).toBe(true);
    expect(await stop(all(GOOD), all(GOOD), flagged(ODD))).toBe(true);
    expect(await stop(all(GOOD), all(GOOD), flagOn({ answer: "matches", print: "TEVA 5728" }, ODD))).toBe(true);
    expect(await stop(all(GOOD), oneOdd(GOOD, { ...BLANK, colors: ["blue"], colorConfidence: 0.95 }))).toBe(true);
  });
  it("says nothing when all it read was the label's own print", async () => { expect(await stop(all(GOOD))).toBe(false); });
});

// Found by break-in round 3. Failed first.
describe("strong evidence in an earlier photo", () => {
  const TEVA = says(0.95, "TEVA", "5728"), BLUE: PillReading = { ...BLANK, colors: ["blue"], colorConfidence: 0.95 };
  const clean = (previous: BottleResult): Promise<BottleResult> => check({ close: all(GOOD), flags: flagged(), previous });
  it.each([["another print in both close-ups", TEVA, TEVA, GOOD], ["one other letter in both close-ups", says(0.9, "93", "2283"), says(0.9, "93", "2283"), GOOD], ["another print in one close-up and the whole photo, neither sure", says(0.52, "TEVA", "5728"), GOOD, says(0.52, "TEVA", "5728")], ["another color", BLUE, BLUE, BLUE]] as const)("%s isn't settled by clean photos", async (_what, close, again, photo) => {
    const first = await check({ close: oneOdd(GOOD, close), photo: oneOdd(GOOD, photo), again, flags: flagged() });
    notFine(first);
    const second = await clean(first), third = await clean(second);
    notFine(second);
    // Poured again, each pill is read afresh; the bottle still isn't fine.
    expect(FINE).not.toContain(third.decision.verdict);
    expect(third.earlier?.held || third.earlier?.red).toBe(true);
  });
  it("a side nobody could read still is", async () => {
    const first = await check({ close: oneOdd(GOOD, BLANK), flags: flagged() });
    expect((await clean(await clean(first))).decision.verdict).toBe("MATCH");
  });
});
