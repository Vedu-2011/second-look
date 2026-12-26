// "Pfizer" is on many Pfizer pills. On its own it says who made a pill, not what the pill is.
import { describe, expect, it } from "vitest";
import { SAMPLE_RESULTS } from "@/lib/sample-results";
import { withoutMakerOnlyMatches } from "./maker-mark";
import type { BottlePill, PillFeatures } from "./types";

const source = SAMPLE_RESULTS[0].result;
const product = { ...source.expected!, imprintRaw: "VGR50;Pfizer", imprintTokens: ["VGR50", "PFIZER"], title: "Sildenafil 50 mg", brand: "Viagra" };
const looks: PillFeatures = { length: 60, width: 40, area: 1900, relativeArea: 1, aspect: 1.5, lab: [60, 0, -30] };
const pill = (number: number, imprintSides: string[], over: Partial<BottlePill> = {}, raw = product.imprintRaw): BottlePill => {
  const own = { ...product, imprintRaw: raw };
  return { number, box: { x: number / 10, y: 0.1, width: 0.05, height: 0.05 }, features: looks,
    result: { ...source, verdict: "MATCH", expected: own, labelProduct: own, matchedProduct: own, reasons: ["old reason"], pill: { ...source.pill, imprintSides, imprintConfidence: 0.9 } }, ...over };
};
const verdicts = (pills: BottlePill[]): string[] => withoutMakerOnlyMatches(pills).map((p) => p.result.verdict);

describe("a maker's name on its own", () => {
  it("is can't tell, not a match", () => {
    const [after] = withoutMakerOnlyMatches([pill(1, ["Pfizer"])]);
    expect(after.result.verdict).toBe("UNSURE");
    expect(after.result.matchedProduct).toBeNull();
    expect(after.result.reasons[0]).toContain("other side");
  });
  it("stays can't tell when pills around it that look the same were confirmed: the wrong pill can look the same too", () => {
    expect(verdicts([pill(1, ["Pfizer"]), pill(2, ["VGR50"]), pill(3, ["VGR 50"])])).toEqual(["UNSURE", "MATCH", "MATCH"]);
  });
  it("is the same for a maker's number, one or two characters, and a strength", () => {
    const teva = { ndc9: "0093-2263", productCode: "000932263", title: "Amoxicillin 500 mg" };
    const own = (sides: string[], raw: string): BottlePill => { const p = pill(1, sides, {}, raw); return { ...p, result: { ...p.result, matchedProduct: { ...p.result.matchedProduct!, ...teva } } }; };
    expect(verdicts([own(["93"], "93;2263")])).toEqual(["UNSURE"]);
    expect(verdicts([own(["G"], "G;45")])).toEqual(["UNSURE"]);
    expect(verdicts([own(["500"], "AMO;500")])).toEqual(["UNSURE"]);
    expect(verdicts([own(["2263"], "93;2263")])).toEqual(["MATCH"]);
    expect(verdicts([own(["93", "2263"], "93;2263")])).toEqual(["MATCH"]);
  });
  it("cannot be backed by other pills that show only the maker's name", () => {
    expect(verdicts([1, 2, 3].map((n) => pill(n, ["Pfizer"])))).toEqual(["UNSURE", "UNSURE", "UNSURE"]);
  });
  it("cannot be backed by pills carried over from an earlier photo", () => {
    expect(verdicts([pill(1, ["Pfizer"]), pill(2, ["VGR50"], { carried: true }), pill(3, ["VGR50"], { carried: true })])[0]).toBe("UNSURE");
  });
});
describe("prints that do say what the pill is", () => {
  it.each([["a number", ["VGR50"], "VGR50;Pfizer"], ["the whole print", ["LASIX"], "LASIX"], ["the medicine's own name", ["VIAGRA"], "50;VIAGRA"]])("%s still matches", (_name, sides, raw) => {
    expect(verdicts([pill(1, sides, {}, raw)])).toEqual(["MATCH"]);
  });
  it("never touches a red or an unsure pill", () => {
    for (const verdict of ["MISMATCH", "UNSURE"] as const) {
      const before = pill(1, ["Pfizer"]), same = { ...before, result: { ...before.result, verdict } };
      expect(withoutMakerOnlyMatches([same])[0]).toBe(same);
    }
  });
});
