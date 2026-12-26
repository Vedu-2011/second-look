// The last break-in test on the local copy: marks between two digits, and a mark that only the look at the whole photo
// saw. "1–2" and "12½" are other prints than "12". The readings are made up; the FDA records are real recorded ones.
import { describe, expect, it } from "vitest";
import type { Product } from "@/lib/fda/types";
import type { PillReading } from "@/lib/verdict-engine";
import real from "@/lib/fda/__fixtures__/real-demo.json";
import recorded from "./__fixtures__/real-readings.json";
import { withLookDoubt } from "./look-differs";
import { hasOtherMark, pointDiffers } from "./print-proof";
import { missedPill } from "./stray-print";
import type { BottlePill } from "./types";

const RAW = "G;12";
const MARKS = ["–", "—", "‐", "‑", "−", "⁄", "∕", "，", "．", "∙", "‧", "・", "˙", "\\", "_", "|", ";", "*", "+", "#", "=", "~", "^", "&", " and ", "..", " ("];
const says = (imprintConfidence: number, ...imprintSides: string[]): PillReading => ({ ...structuredClone(recorded.g12 as PillReading), imprintSides, imprintConfidence });
const metformin = Object.values((real as unknown as { products: Record<string, Product | null> }).products).find((p) => p?.title?.startsWith("Metformin"))!;

describe("a mark between two digits is another print", () => {
  it.each(MARKS)("1%s2 is not 12", (mark) => {
    for (const raw of [RAW, "G12"]) expect(pointDiffers(raw, "", ["G", `1${mark}2`]), raw).toBe(true);
  });
  it("the record's own print, its spacing and its own pieces are left alone", () => {
    expect(pointDiffers(RAW, "", ["G", "12"])).toBe(false);
    expect(pointDiffers(RAW, "", ["G", "1 2"])).toBe(false);
    for (const between of MARKS.filter((m) => m !== "..")) expect(pointDiffers("93;2263", "", [`93${between}2263`]), between).toBe(false);
    expect(pointDiffers("LUPIN;2.5", "", ["LUPIN", "2.5"])).toBe(false);
    expect(pointDiffers("LUPIN;2;5", "", ["LUPIN", "2.5"])).toBe(false);
  });
});

describe("a mark only the whole photo shows", () => {
  const pill = { number: 1, result: { verdict: "MATCH", matchedProduct: metformin, labelProduct: metformin, pill: says(0.9, "G", "12"), reasons: [] } } as unknown as BottlePill;
  it.each(["12½", "1.2", "1–2"])("G / %s takes the match away", (side) => {
    expect(withLookDoubt(pill, says(0.9, "G", side))).toMatchObject({ openPrint: true, result: { verdict: "UNSURE", matchedProduct: null } });
    expect(missedPill(says(0.9, "G", side), [metformin.imprintRaw!], [metformin])).toBe(true);
  });
  it("the same print, or a guess, changes nothing", () => {
    expect(withLookDoubt(pill, says(0.9, "G", "12"))).toBe(pill);
    expect(withLookDoubt(pill, says(0.2, "G", "1.2"))).toBe(pill);
    expect(missedPill(says(0.9, "G", "12"), [metformin.imprintRaw!], [metformin])).toBe(false);
  });
  it("a far look that missed the point is no proof of another print", () => expect(hasOtherMark("LUPIN;2.5", "", ["LUPIN", "25"])).toBe(false));
  it("never touches a red", () => {
    const red = { ...pill, result: { ...pill.result, verdict: "MISMATCH" } } as BottlePill;
    expect(withLookDoubt(red, says(0.9, "G", "1.2"))).toBe(red);
  });
});
