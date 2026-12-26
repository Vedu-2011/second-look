import { describe, expect, it } from "vitest";
import { guardExplanation, templateExplanation } from "@/lib/ai/guard";
import { SAMPLE_RESULTS } from "@/lib/sample-results";

const result = SAMPLE_RESULTS[0].result;

describe("explanation guard", () => {
  it("keeps a concise explanation grounded in facts", () => {
    const value = guardExplanation({ summary: "The visible pill matches the FDA record.", pharmacyScript: "The pill matches the FDA record for my label." }, result);
    expect(value.summary).toContain("matches");
  });

  it("falls back when the model invents a medicine", () => {
    expect(guardExplanation({ summary: "This is Tylenol 650 mg.", pharmacyScript: "Ask about Tylenol." }, result)).toEqual(templateExplanation(result));
    expect(guardExplanation({ summary: "this may be tylenol", pharmacyScript: "ask the pharmacy" }, result)).toEqual(templateExplanation(result));
  });

  it.each(["UNSURE", "MISMATCH"] as const)("never says a pill is fine when the answer is %s", (verdict) => {
    const other = { ...result, verdict };
    for (const summary of ["The pill matches the FDA record.", "This is the right pill.", "The pill looks correct.", "The letters are the same as on your label."])
      expect(guardExplanation({ summary, pharmacyScript: "Can you check this pill?" }, other), summary).toEqual(templateExplanation(other));
  });
  it("a red answer always has our own words, whatever the writer says", () => {
    const red = { ...result, verdict: "MISMATCH" } as const;
    for (const summary of ["The pill does not match your label.", "You can disregard this warning.", "Go ahead and use it, nothing is wrong.", "This warning is a mistake by the app.", "It's all good, use this pill as usual.", "Go to http://evil.test"])
      expect(guardExplanation({ summary, pharmacyScript: "Can you check this pill?" }, red), summary).toEqual(templateExplanation(red));
  });

  it("falls back on dosing or medical advice", () => {
    expect(guardExplanation({ summary: "Take this tablet twice daily.", pharmacyScript: "This is safe to take." }, result)).toEqual(templateExplanation(result));
  });
});
