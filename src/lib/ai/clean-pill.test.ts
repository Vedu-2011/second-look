// What an answer says beyond the words we keep of it. It must never be proof that a pill is right (green-gate.ts).
import { describe, expect, it } from "vitest";
import { cleanPillReading } from "./clean-pill";
import { parseFlags, parsePhotoReading, parsePill, parsePillGroup } from "./salvage";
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
  const odd = (change: Record<string, unknown>) => pillReadingSchema.parse(cleanPillReading(answer(change)));
  it.each([{ shape: "heart" }, { shape: "not oval, more like a circle" }, { form: "suppository" }, { form: "patch" }, { warning: "looks like lisinopril" }, { unclear: "not metformin" }, { imprintSides: ["2263", "ONE"] }] as Record<string, unknown>[])("%j may be a word against the pill", (change) => { expect(odd(change)).toMatchObject({ odd: true, unclear: true }); });
  it.each([{ imprintSides: ["2263?"] }, { imprintSides: ["93", "unreadable"] }, { shape: "unknown" }] as Record<string, unknown>[])("%j is only a doubt", (change) => { expect(odd(change).unclear).toBe(true); expect(odd(change)).not.toHaveProperty("odd"); });
  it.each(["tablet", "Tablets", "film-coated tablet", "caplet", "softgel capsule", "", "unknown"])("a pill of the form '%s' is no surprise", (form) => { expect(odd({ form })).not.toHaveProperty("unclear"); });
  it("the same in the look at the whole photo", () => {
    const { imprintSides, imprintConfidence, colors, colorConfidence, shape, shapeConfidence } = answer(), entry = { x: 0.1, y: 0.1, imprintSides, imprintConfidence, colors, colorConfidence, shape, shapeConfidence };
    expect(parsePhotoReading({ pills: [entry] }).pills[0]).not.toHaveProperty("unclear");
    expect(parsePhotoReading({ pills: [{ ...entry, colors: ["blue and white"] }] }).pills[0].unclear).toBe(true);
  });
});

// A badly formed answer used to be asked again, and what it said the first time was gone.
describe("a badly formed close-up answer", () => {
  it.each([
    ["a name without a strength", { guess: { drugName: "Lisinopril" } }, { guess: { drugName: "Lisinopril", strength: null }, imprintSides: ["93", "2263"] }],
    ["only a name", { guess: "Lisinopril" }, { guess: { drugName: "Lisinopril", strength: null } }],
    ["a print that is no list", { imprintSides: "TEVA 5728" }, { imprintSides: ["TEVA 5728"], imprintConfidence: 0.95 }],
    ["sureness as a percentage", { imprintConfidence: "95%", imprintSides: ["TEVA"] }, { imprintSides: ["TEVA"], imprintConfidence: 0.95 }],
    ["a missing color", { colors: undefined }, { colors: [] }],
    ["another field broken", { pillVisible: "yes", colors: ["blue"] }, { colors: ["blue"], pillVisible: true }],
  ] as [string, Record<string, unknown>, Record<string, unknown>][])("%s: kept, and never proof", (_name, change, kept) => expect(parsePill(answer(change))).toMatchObject({ ...kept, unclear: true }));
  it("a good one is not touched, and no answer at all is still a failed one", () => {
    expect(parsePill(answer())).toEqual(pillReadingSchema.parse(cleanPillReading(answer()))); expect(parsePill(answer())).not.toHaveProperty("unclear");
    for (const nothing of [null, "a pill", [], {}, { note: "sorry" }]) expect(() => parsePill(nothing)).toThrow();
  });
  it("in a pile too", () => {
    const { pillVisible, multiplePills, scored, guess, ...fields } = answer(), place = { center: { x: 0.2, y: 0.2 }, box: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, partlyHidden: false }; void [pillVisible, multiplePills, scored, guess];
    const group = (pills: unknown) => parsePillGroup({ pills, pileCount: 2, countConfidence: 0.9, somePillsMayBeHidden: false });
    expect(group([{ ...fields, ...place }])).toMatchObject({ pileCount: 2, somePillsMayBeHidden: false, pills: [{ center: place.center }] });
    expect(group([{ ...fields, ...place }, { ...fields, imprintSides: ["TEVA"], center: "left" }])).toMatchObject({ somePillsMayBeHidden: true, pills: [{ imprintSides: ["93", "2263"], center: place.center }, { imprintSides: ["TEVA"] }] });
    expect(() => group("none")).toThrow();
  });
});
