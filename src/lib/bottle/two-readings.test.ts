// The whole-photo look beside each close-up: who a reading belongs to, and what two or three readings say together.
import { describe, expect, it } from "vitest";
import type { AiPhotoReading } from "@/lib/ai/schemas";
import type { PillReading } from "@/lib/verdict-engine";
import { neighbourSupport } from "./neighbours";
import { pairPhotoReadings } from "./photo-look";
import { disagrees, sameReading, settleThree, settleTwo, standing } from "./two-readings";
import type { PillFeatures } from "./types";

const read = (imprintConfidence: number, ...imprintSides: string[]): PillReading =>
  ({ imprintSides, imprintConfidence, colors: ["white"], colorConfidence: 0.9, shape: "round", shapeConfidence: 0.9, form: "tablet", pillVisible: true, multiplePills: false, photoProblems: [], scored: false, guess: null }) as unknown as PillReading;
const LABEL = ["WATSON;607", "G;12"];

describe("which pill a whole-photo reading is about", () => {
  const image = { width: 1000, height: 1000 };
  const boxes = [[0.1, 0.1], [0.5, 0.1], [0.1, 0.5], [0.5, 0.5]].map(([x, y]) => ({ x, y, width: 0.1, height: 0.1 }));
  const look = (points: [number, number][]): AiPhotoReading => ({ pills: points.map(([x, y], i) => ({ x, y, imprintSides: [`P${i}`], imprintConfidence: 0.8, colors: ["white"], colorConfidence: 0.9, shape: "round", shapeConfidence: 0.9 })) });
  const middles: [number, number][] = [[0.15, 0.15], [0.55, 0.15], [0.15, 0.55], [0.55, 0.55]];
  const prints = (l: AiPhotoReading | null): (string | null)[] => pairPhotoReadings(l, boxes, image).map((p) => p?.imprintSides[0] ?? null);

  it("pairs by position, whatever order the pills were listed in", () => {
    expect(prints(look([middles[2], middles[0], middles[3], middles[1]]))).toEqual(["P1", "P3", "P0", "P2"]);
  });
  it("undoes a look that stretched the photo top to bottom", () => {
    expect(prints(look(middles.map(([x, y]) => [x, y / 0.75])))).toEqual(["P0", "P1", "P2", "P3"]);
  });
  it("gives a pill with no point near it nothing", () => {
    expect(prints(look([middles[0], middles[1], middles[2], [0.9, 0.9]]))).toEqual(["P0", "P1", "P2", null]);
  });
  it("uses none of it when the points as a whole don't land on the pills", () => {
    expect(prints(look([middles[0], [0.9, 0.3], [0.3, 0.9], [0.8, 0.8]]))).toEqual([null, null, null, null]);
  });
  it("never gives one reading to two pills, or two readings to one", () => {
    expect(prints(look([...middles, [0.16, 0.15]]))).toEqual(["P0", "P1", "P2", "P3"]);
  });
  it("a failed look gives every pill nothing", () => expect(prints(null)).toEqual([null, null, null, null]));
});

describe("where a print stands against the label's FDA records", () => {
  it.each([
    ["the whole print", ["WATSON", "607"], "whole"], ["one side", ["607"], "side"], ["one digit off", ["WATSON 609"], "nearMiss"],
    ["upside down, one digit off", ["L09"], "nearMiss"], ["another medicine", ["TYLENOL", "500"], "foreign"],
    ["the maker's name with another number", ["MYLAN 184"], "foreign"],
  ])("%s", (_name, sides, expected) => expect(standing(read(0.8, ...sides), LABEL)).toBe(expected));
  it("a number near one version doesn't excuse a name that isn't on it", () => expect(standing(read(0.8, "MYLAN", "184"), ["181;O"])).toBe("foreign"));
  it("a print turned upside down is a near miss, not another medicine", () => expect(standing(read(0.8, "698"), ["869;barr"])).toBe("nearMiss"));
});

describe("two readings of one pill", () => {
  it("spacing makes no difference", () => expect(sameReading(read(0.6, "MYLAN L23"), read(0.6, "MYLAN", "L 2 3"))).toBe(true));
  it("agreeing on a listed print clears the bar", () => expect(settleTwo(read(0.5, "WATSON", "607"), read(0.6, "WATSON 607"), LABEL)).toMatchObject({ reading: { imprintConfidence: 0.7 }, evidence: { agreed: true } }));
  it("agreeing on a print that is on no version clears the bar too, so the engine can say no", () =>
    expect(settleTwo(read(0.5, "FH1"), read(0.7, "FH1"), LABEL)?.reading.imprintConfidence).toBe(0.7));
  it("two guesses that agree are still guesses", () => expect(settleTwo(read(0.3, "FH1"), read(0.4, "FH1"), LABEL)).toBeNull());
  it("agreeing one digit off the label stays open unless both were sure", () => {
    expect(settleTwo(read(0.5, "WATSON 609"), read(0.75, "WATSON 609"), LABEL)).toBeNull();
    expect(settleTwo(read(0.75, "WATSON 609"), read(0.75, "WATSON 609"), LABEL)?.evidence.agreed).toBe(true);
  });
  it("a maker's name alone never confirms", () => {
    const settled = settleTwo(read(0.6, "WATSON"), read(0.9, "WATSON"), LABEL);
    expect(settled).toMatchObject({ evidence: { agreed: true, partial: true } });
    expect(settled!.reading.imprintConfidence).toBeLessThan(0.7);
  });
  it("one foreign letter needs a sure look, or a pill that also looks unlike the rest", () => {
    const [close, photo] = [read(0.6, "V"), read(0.5, "V")];
    expect(settleTwo(close, photo, LABEL)).toBeNull();
    expect(settleTwo(close, photo, LABEL, true)?.reading.imprintConfidence).toBe(0.7);
  });
  it("different readings settle nothing when one of them could be the label", () => {
    expect(settleTwo(read(0.8, "93"), read(0.8, "WATSON 607"), LABEL)).toBeNull();
    expect(disagrees(read(0.8, "93"), read(0.8, "WATSON 607"), LABEL)).toBe(true);
  });
  it("an agreed print never raises color or shape", () => {
    const settled = settleTwo({ ...read(0.5, "607"), colorConfidence: 0.2 }, read(0.75, "607"), LABEL);
    expect(settled?.reading.colorConfidence).toBe(0.2);
  });
});

describe("with a third reading", () => {
  it("two that agree win over an unsure third", () => expect(settleThree(read(0.4, "10"), read(0.6, "FH1"), read(0.6, "FH1"), LABEL).evidence.agreed).toBe(true));
  it("but not over one that was sure of something else", () => {
    const settled = settleThree(read(0.8, "WATSON 607"), read(0.6, "FH1"), read(0.6, "FH1"), LABEL);
    expect(settled.evidence.agreed).toBe(false);
    expect(settled.reading.imprintConfidence).toBeLessThan(0.7);
  });
  it("three different readings stay uncertain", () => expect(settleThree(read(0.6, "FH1"), read(0.6, "WATSON"), read(0.6, "C5"), LABEL).reading.imprintConfidence).toBeLessThan(0.7));
});

describe("pills that look and read the same", () => {
  const features = (r: number): PillFeatures => ({ relativeArea: 1, aspect: 1, lab: [r, 0, 0] }) as unknown as PillFeatures;
  const evidence = { agreed: true, firstConfidence: 0.7, secondConfidence: 0.7, firstImprint: ["607"], secondImprint: ["607"] };
  const sure = { reading: read(0.8, "607"), evidence, features: features(90), photo: read(0.8, "607") };
  const last = (pill: Parameters<typeof neighbourSupport>[0][number], n = 2): number => neighbourSupport([...Array.from({ length: n }, () => sure), pill], LABEL).at(-1)!.reading.imprintConfidence;
  const own = { reading: read(0.55, "607"), features: features(90), photo: read(0.5, "607") };

  it("two of them back a pill's own weaker print", () => expect(last(own)).toBe(0.7));
  it("one is not enough", () => expect(last(own, 1)).toBe(0.55));
  it("a pill with no print of its own gets nothing", () => expect(last({ ...own, reading: read(0.6) })).toBe(0.6));
  it("a print on no version of the medicine is never backed", () => expect(last({ ...own, reading: read(0.55, "93") })).toBe(0.55));
  it("a pill that looks different gets nothing", () => expect(last({ ...own, features: features(20) })).toBe(0.55));
  it("a photo look that read something else, or never saw the pill, gets nothing", () => {
    expect(last({ ...own, photo: read(0.4, "FH1") })).toBe(0.55);
    expect(last({ ...own, photo: null })).toBe(0.55);
  });
  it("they never stand in for a second look that saw no print, only guessed at it, or failed", () => {
    expect(last({ ...own, photo: read(0.2) })).toBe(0.55);
    expect(last({ ...own, photo: read(0.1, "607") })).toBe(0.55);
    expect(last({ ...own, photo: read(0.49, "607") })).toBe(0.55);
    expect(last({ ...own, evidence: { ...evidence, failed: true } })).toBe(0.55);
    expect(last({ ...own, evidence: { ...evidence, agreed: false, failed: true } })).toBe(0.55);
  });
});
