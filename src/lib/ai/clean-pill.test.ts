// What an answer says beyond the words we keep of it. It must never be proof that a pill is right (green-gate.ts).
import { describe, expect, it } from "vitest";
import { cleanPillReading } from "./clean-pill";
import { parseFlags, parsePhotoReading } from "./salvage";
import { pillReadingSchema } from "./schemas";

const answer = (change: Record<string, unknown> = {}) => ({ imprintSides: ["93", "2263"], imprintConfidence: 0.95, colors: ["white"], colorConfidence: 0.9, shape: "oval", shapeConfidence: 0.9, form: "tablet", pillVisible: true, multiplePills: false, photoProblems: [], scored: null, guess: null, ...change });
const unclear = (change: Record<string, unknown>) => pillReadingSchema.parse(cleanPillReading(answer(change))).unclear ?? false;

describe("a close-up answer that says more than we keep", () => {
  it.each([{ colors: ["blue and white"] }, { colors: ["not white"] }, { colors: ["white or blue"] }, { colors: ["blue-green"] }, { shape: "not oval" }, { shape: "oval or round" }, { shape: "round, oval" }, { shape: "blob oval" }, { imprintSides: ["93", "unreadable"] }, { imprintSides: ["2263", "Illegible."] },
    { imprintSides: ["2263", "ONE"] }, { imprintSides: ["2263", "THE OTHER"] }, { imprintSides: ["2263 AND"] }, { warning: "this is another medicine" }, { guess: { drugName: "Amoxicillin", strength: null, note: "no" } }] as Record<string, unknown>[])("%j", (change) => { expect(unclear(change)).toBe(true); });
  it.each([{}, { colors: ["light orange"] }, { colors: ["pinkish brown"] }, { colors: ["off-white"] }, { colors: ["Off White", "GREY"] }, { shape: "capsule-shaped" }, { shape: "rounded square" }, { shape: "oval/capsule" }, { shape: "" }, { imprintSides: ["2263", "blank"] }, { imprintSides: [] }, { imprintSides: ["logo on one side", "2263"] }, { imprintSides: ["TV on cap", "2263"] }, { unclear: false }] as Record<string, unknown>[])("but not %j", (change) => { expect(unclear(change)).toBe(false); });
  it.each(["G 12?", "2263?", "22..", "22…"])("a print it wasn't sure of itself: %s", (print) => {
    expect(unclear({ imprintSides: [print] })).toBe(true);
    expect(parseFlags({ pills: [{ x: 0.1, y: 0.1, print, answer: "matches" }] })).toMatchObject({ lost: true });
    expect(parseFlags({ pills: [{ x: 0.1, y: 0.1, print: "G 12", answer: "matches" }] }).lost).toBeUndefined();
  });
  it("keeps everything that could speak against the pill", () => {
    expect(pillReadingSchema.parse(cleanPillReading(answer({ imprintSides: ["TEVA", "ONE"], extra: 1 })))).toMatchObject({ imprintSides: ["TEVA", "ONE"], unclear: true });
  });
  it("the same in the look at the whole photo", () => {
    const { imprintSides, imprintConfidence, colors, colorConfidence, shape, shapeConfidence } = answer(), entry = { x: 0.1, y: 0.1, imprintSides, imprintConfidence, colors, colorConfidence, shape, shapeConfidence };
    expect(parsePhotoReading({ pills: [entry] }).pills[0]).not.toHaveProperty("unclear");
    expect(parsePhotoReading({ pills: [{ ...entry, colors: ["blue and white"] }] }).pills[0].unclear).toBe(true);
  });
});
