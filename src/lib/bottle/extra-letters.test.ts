// "PAD 112" on a pill whose FDA record says "112": never a match, and no longer a false red.
import { describe, expect, it } from "vitest";
import { SAMPLE_RESULTS } from "@/lib/sample-results";
import type { CheckResult } from "@/lib/check-service";
import { withoutUnfairRed } from "./extra-letters";

const source = SAMPLE_RESULTS[0].result;
const product = { ...source.expected!, imprintRaw: "112", imprintTokens: ["112"] };
const data = { labelProduct: product, sameDrugProducts: [] };
const red = (imprintSides: string[], over: Partial<CheckResult> = {}): CheckResult => ({ ...source, verdict: "MISMATCH", identifiedAs: null, matchedProduct: null, reasons: ["old reason"], pill: { ...source.pill, imprintSides, imprintConfidence: 0.95 }, ...over });

describe("letters the FDA record leaves out", () => {
  it("turn a red into can't tell, never into a match", () => {
    const after = withoutUnfairRed(red(["PAD 112"]), data);
    expect(after.verdict).toBe("UNSURE");
    expect(after.matchedProduct).toBeNull();
    expect(after.reasons[0]).toContain("can't confirm it or rule it out");
  });
  it("also count for another maker's record of the same medicine", () => {
    expect(withoutUnfairRed(red(["PAD 112"]), { labelProduct: { ...product, imprintRaw: "44;291" }, sameDrugProducts: [product] }).verdict).toBe("UNSURE");
  });
  it.each([["another number", ["PAD 113"]], ["more numbers", ["PAD 112 5"]], ["another print", ["TYLENOL 500"]]])("%s stays red", (_name, sides) => {
    expect(withoutUnfairRed(red(sides), data).verdict).toBe("MISMATCH");
  });
  it("a print the FDA lists for another medicine stays red", () => {
    expect(withoutUnfairRed(red(["PAD 112"], { identifiedAs: { ...product, imprintRaw: "PAD;112" } }), data).verdict).toBe("MISMATCH");
  });
  it("leaves every other verdict exactly as it was", () => {
    for (const verdict of ["MATCH", "UNSURE", "SAME_MEDICINE_DIFFERENT_MAKER"] as const) {
      const before = red(["PAD 112"], { verdict });
      expect(withoutUnfairRed(before, data)).toBe(before);
    }
  });
});
