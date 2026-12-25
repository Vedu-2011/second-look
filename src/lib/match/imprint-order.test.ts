// The same print written another way is the same print. A weak or partial match never becomes a "match" here.
import { describe, expect, it } from "vitest";
import { compareImprint, hasExtraLettersOnly } from "./imprint";

describe("the same print written in another order or with other separators", () => {
  it.each([
    ["7152;TV", ["TV/7152"]],
    ["7152;TV", ["TV7152"]],
    ["West;ward;3141", ["3141 West-ward"]],
    ["West;ward;3141", ["West-ward on cap; 3141 on body"]],
    ["Z;2407", ["2407 / Z"]],
    ["61;61;V", ["61|61", "V"]],
    ["TEVA;738", ["738 TE VA"]],
    ["500/125;AMC", ["AMC", "500/125"]],
  ])("%s is read from %j", (fda, pill) => {
    expect(compareImprint(fda, pill, false)).toEqual({ result: "exact", partial: false });
  });
  it("one side written twice counts once", () => {
    expect(compareImprint("G;2004", ["G 2004", "G 2004"], false).result).toBe("exact");
    expect(compareImprint("Cleocin;75;mg", ["CLEOCIN 75 mg", "CLEOCIN 75 mg"], false).result).toBe("exact");
  });
  it("one side on its own is still only part of the print", () => {
    expect(compareImprint("West;ward;3141", ["West-ward"], false)).toEqual({ result: "exact", partial: true });
  });
});

describe("a different print stays different", () => {
  it.each([
    ["7152;TV", ["TV/7153"]],
    ["1;2", ["21"]],
    ["TEVA;738", ["TEVA 730"]],
    ["112", ["PAD 112"]],
    ["500/125;AMC", ["850/100"]],
    ["93;7253", ["93 7254", "93 7254"]],
    ["A;50", ["A 5/0 1"]],
  ])("%s is not %j", (fda, pill) => {
    expect(compareImprint(fda, pill).result).toBe("none");
  });
  it("look-alike characters in a new order are never enough for a match", () => {
    expect(compareImprint("7152;TV", ["TV7I52"])).toMatchObject({ result: "close", requiresExact: true });
  });
});

describe("extra letters the FDA record leaves out", () => {
  it("sees a maker's letters beside the whole FDA print", () => {
    expect(hasExtraLettersOnly("112", ["PAD 112"])).toBe(true);
    expect(hasExtraLettersOnly("112", ["PAD", "112"])).toBe(true);
  });
  it.each([
    ["10", ["TEVA 10"]], // too short to mean much
    ["112", ["PAD 1120"]], // the FDA print is not there as a whole
    ["112", ["PAD 112 5"]], // extra numbers are a different print
    ["IP;112", ["PAD 112"]], // part of the FDA print is missing
    ["LASIX", ["LASIX AB"]], // no number to hold on to
    ["112", ["112"]], // nothing extra
    ["", ["PAD 112"]],
  ])("does not see it in %s against %j", (fda, pill) => {
    expect(hasExtraLettersOnly(fda, pill)).toBe(false);
  });
});
