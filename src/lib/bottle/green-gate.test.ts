// The gate is the one place that lets a pill or a bottle be called fine (green-gate.ts). These tests start from a photo where
// everything is proven, then take away or spoil one thing at a time: every single one must stop the green answer.
import { describe, expect, it } from "vitest";
import type { CheckResult } from "@/lib/check-service";
import type { Product } from "@/lib/fda/types";
import type { PillReading } from "@/lib/verdict-engine";
import { missingFor, missingForBottle, namesAnother, onlyOnProof, readsWholePrint, proveOnePill, provePills, speaksAgainstAll, stillHeld, type BottleMissing } from "./green-gate";
import type { BottlePill } from "./types";

const PRODUCT = { title: "Amoxicillin 500 mg", imprintRaw: "93;2263", colorCodes: ["C48325"], colorText: "white", shapeCode: "C48345" } as unknown as Product;
const read = (change: Partial<PillReading> = {}): PillReading => ({ imprintSides: ["93", "2263"], imprintConfidence: 0.95, colors: ["white"], colorConfidence: 0.9, shape: "oval", shapeConfidence: 0.9, form: "tablet", pillVisible: true, multiplePills: false, ...change } as PillReading);
const seen = (change: Partial<PillReading> = {}) => { const r = read(change); return { x: 0.15, y: 0.15, imprintSides: r.imprintSides, imprintConfidence: r.imprintConfidence, colors: r.colors as never, colorConfidence: r.colorConfidence, shape: r.shape ?? "", shapeConfidence: r.shapeConfidence }; };
const YES = { x: 0.15, y: 0.15, print: "93 2263", answer: "matches" as const };
const match = (pill = read()): CheckResult => ({ verdict: "MATCH", matchedProduct: PRODUCT, expected: PRODUCT, label: { drugName: "Amoxicillin" }, pill, features: [], evidence: [], reasons: [] } as unknown as CheckResult);
const pill = (change: Partial<BottlePill> = {}): BottlePill => ({ number: 1, box: { x: 0.1, y: 0.1, width: 0.1, height: 0.1 }, result: match(), heard: { readings: [read()], failed: 0 }, ...change } as BottlePill);
const looks = (...readings: unknown[]): Partial<BottlePill> => ({ heard: { readings: readings as PillReading[], failed: 0 } });

it("a pill with every proof lacks nothing", () => {
  expect(missingFor(pill(), seen(), YES)).toEqual([]);
  expect(missingFor(pill(looks(read(), read({ imprintConfidence: 0.3 }))), seen({ imprintSides: [], imprintConfidence: 0 }), { ...YES, print: "" })).toEqual([]);
});

/** Every way to spoil one proof. Each must leave something missing. */
const SPOILED: Record<string, () => ReturnType<typeof missingFor>> = {
  "no match": () => missingFor(pill({ result: { ...match(), verdict: "UNSURE" } }), seen(), YES),
  "no FDA record": () => missingFor(pill({ result: { ...match(), matchedProduct: null } }), seen(), YES),
  "a record without a print": () => missingFor(pill({ result: { ...match(), matchedProduct: { ...PRODUCT, imprintRaw: "" } } }), seen(), YES),
  "no close-up": () => missingFor(pill(looks()), seen(), YES),
  "no note of the close-ups": () => missingFor(pill({ heard: undefined }), seen(), YES),
  "a close-up that failed": () => missingFor(pill({ heard: { readings: [read()], failed: 1 } }), seen(), YES),
  "only half of the shared print": () => missingFor(pill({ result: match(read({ imprintSides: ["93"] })) }), seen(), YES),
  "no color": () => missingFor(pill({ result: match(read({ colorConfidence: 0.4 })) }), seen(), YES),
  "no shape": () => missingFor(pill({ result: match(read({ shapeConfidence: 0.4 })) }), seen(), YES),
  "no place in the whole photo": () => missingFor(pill(), undefined, YES),
  "no answer": () => missingFor(pill(), seen(), undefined),
  "the reader names another medicine": () => missingFor(pill(looks(read({ imprintSides: ["2263"], guess: { drugName: "Trazodone hydrochloride" } }))), seen(), YES),
  ...Object.fromEntries((["carried", "consensus", "odd", "appearanceWarning", "softened", "openPrint", "aiFlag", "fromPile", "faceDown"] as const).map((k) => [`marked ${k}`, () => missingFor(pill({ [k]: true } as never), seen(), YES)])),
  ...Object.fromEntries(["cant_tell", "does_not_match", "Matches!", "", undefined, null, 1, {}].map((answer) => [`answer ${JSON.stringify(answer)}`, () => missingFor(pill(), seen(), { ...YES, answer: answer as never })])),
};
it.each(Object.keys(SPOILED))("%s: not fine", (name) => { expect(SPOILED[name]().length).toBeGreaterThan(0); });

describe("any look at another print, color or shape, however faint, in any place", () => {
  const PRINTS = [["TEVA"], ["93", "2264"], ["93", "2263", "5"], ["IP", "465"], ["98", "2263"], ["Ω"]];
  for (const sure of [0, 0.05, 0.3, 0.6, 1]) for (const imprintSides of PRINTS)
    it(`${imprintSides.join(" / ")} at ${sure}`, () => {
      const odd = read({ imprintSides, imprintConfidence: sure });
      expect(missingFor(pill(looks(odd)), seen(), YES)).toContain("otherPrint");
      expect(missingFor(pill(looks(read(), odd)), seen(), YES)).toContain("otherPrint");
      expect(missingFor(pill(), seen({ imprintSides, imprintConfidence: sure }), YES)).toContain("otherPrint");
      expect(missingFor(pill(), seen(), { ...YES, print: imprintSides.join(" ") })).toContain("answer");
    });
  it.each([{ colors: ["blue"] }, { shape: "round" }])("%j", (change) => {
    expect(missingFor(pill(looks(read(), read(change))), seen(), YES)).toContain("otherLook");
    expect(missingFor(pill(), seen(change), YES)).toContain("otherLook");
  });
});

describe("a close-up answer that isn't whole", () => {
  const FIELDS = ["imprintSides", "imprintConfidence", "colors", "colorConfidence", "shape", "shapeConfidence", "pillVisible", "multiplePills"] as const;
  const WRONG: unknown[] = [undefined, null, NaN, -1, 2, "0.9", {}, [1], "yes"];
  for (const field of FIELDS) it(field, () => {
    for (const value of WRONG) {
      if ((field === "shape" && typeof value === "string")) continue; // Any word is a shape's right form.
      const missing = missingFor(pill(looks(read(), { ...read(), [field]: value })), seen(), YES);
      expect(missing, JSON.stringify(value)).toContain("closeUp");
      if (field in seen()) expect(missingFor(pill(), { ...seen(), [field]: value }, YES), JSON.stringify(value)).toContain("photo");
    }
  });
});

describe("the bottle", () => {
  const flags = { pills: [YES] }, look = { pills: [seen()] }, all = { proofs: [{ number: 1, missing: [] }], clumps: [], stray: false, unresolved: 0, labelDoubt: false, against: false, flags, look };
  const green = { verdict: "MATCH" as const, title: "", instruction: "", matched: 1, unreadable: 0, flagged: [] };
  it("lacks nothing when every pill is proven and both looks count the same", () => {
    expect(missingForBottle(all)).toEqual([]); expect(onlyOnProof(green, [])).toBe(green);
  });
  const SPOIL: [BottleMissing, object][] = [["pills", { proofs: [] }], ["pill", { proofs: [{ number: 1, missing: ["color"] }] }], ["touching", { clumps: [{ kind: "touching" }] }], ["touching", { clumps: [{ kind: "cutoff" }] }], ["unnumbered", { stray: true }], ["count", { look: { pills: [] } }], ["count", { flags: { pills: [YES, YES] } }], ["answers", { look: null }], ["answers", { flags: null }], ["answers", { flags: { ...flags, lost: 1 } }], ["earlier", { unresolved: 1 }], ["label", { labelDoubt: true }], ["against", { against: true }]];
  it.each(SPOIL)("lacks %s with %j", (name, change) => {
    const missing = missingForBottle({ ...all, ...change } as never);
    expect(missing).toContain(name);
    for (const verdict of ["MATCH", "LOOKS_RIGHT"] as const) expect(onlyOnProof({ ...green, verdict }, missing).verdict).toBe("UNSURE");
  });
  it("never softens a red or a warning", () => {
    for (const verdict of ["MISMATCH", "WARNING", "FACE_DOWN"] as const) expect(onlyOnProof({ ...green, verdict }, ["against"]).verdict).toBe(verdict);
  });
  it("something against the label holds the bottle, and what was open stays open", () => {
    expect(stillHeld(null, false, 3)).toBeNull();
    expect(stillHeld(null, true, 3)).toMatchObject({ held: true });
    expect(stillHeld({ red: true, question: false, pills: 5 }, true, 3)).toEqual({ red: true, question: false, pills: 5, held: true });
  });
  it("an unproven pill loses its match and its record, and the notes stay out of the result", () => {
    const { pills } = provePills([pill()], { flags: null, look }, { width: 1000, height: 1000 });
    expect(pills[0].result).toMatchObject({ verdict: "UNSURE", matchedProduct: null }); expect(pills[0]).not.toHaveProperty("heard");
  });
});

it("a short print is made of whole pieces, side by side or glued, and nothing else", () => {
  for (const sides of [["G", "12"], ["G 12"], ["G12"], ["12", "G"], ["G/12"]]) expect(readsWholePrint("G;12", sides), sides.join()).toBe(true);
  for (const sides of [["G1", "2"], ["G", "1", "2"], ["G", "1 2 2"], ["G", "12", "2"]]) expect(readsWholePrint("G;12", sides), sides.join()).toBe(false);
  expect(readsWholePrint("I2", ["I 2"])).toBe(true); expect(readsWholePrint("I2", ["I", "2"])).toBe(false);
  expect(proveOnePill({ ...match(read({ imprintSides: ["G1", "2"] })), matchedProduct: { ...PRODUCT, imprintRaw: "G;12" } }, [read({ imprintSides: [] })]).verdict).toBe("UNSURE");
});

it("one word in common is not the same medicine", () => {
  const says = (title: string, drugName: string, strength?: string, label = "") => namesAnother(read({ imprintSides: ["12"], guess: { drugName, strength } }), { ...PRODUCT, title, imprintRaw: "G;12" } as Product, label);
  const METFORMIN = "metformin hydrochloride 500 mg", ZESTORETIC = "hydrochlorothiazide 12.5 mg / lisinopril 20 mg";
  for (const [title, name, strength] of [[METFORMIN, "Tramadol hydrochloride", "50 mg"], [METFORMIN, "Tramadol hydrochloride"], [METFORMIN, "Metformin hydrochloride", "1000 mg"], [METFORMIN, "Metformin 850 mg"], [METFORMIN, "Metformin ER"], [METFORMIN, "Glipizide and metformin"],
    [ZESTORETIC, "Hydrochlorothiazide"], [ZESTORETIC, "Lisinopril", "20 mg"], [METFORMIN, "Метформин"]]) expect(says(title!, name!, strength), `${name} ${strength}`).toBe(true);
  for (const [title, name, strength] of [[METFORMIN, "Metformin"], [METFORMIN, "metformin HCl", "500 mg"], [METFORMIN, "Metformin hydrochloride tablet", "500 mg"], [ZESTORETIC, "Lisinopril and hydrochlorothiazide", "20 mg/12.5 mg"], [ZESTORETIC, "lisinopril / hydrochlorothiazide 20-12.5 mg"]]) expect(says(title!, name!, strength), `${name} ${strength}`).toBe(false);
  expect(says(METFORMIN, "Glucophage", undefined, "Glucophage")).toBe(false);
});

it("an answer that says more than we keep of it proves nothing", () => {
  expect(missingFor(pill(looks(read(), read({ unclear: true }))), seen(), YES)).toContain("closeUp");
  expect(missingFor(pill(), { ...seen(), unclear: true }, YES)).toContain("photo");
  expect(proveOnePill(match(), [read({ unclear: true })]).verdict).toBe("UNSURE");
});

it("what one look said against a pill holds the bottle, also when that pill was never matched", () => {
  const held = (p: BottlePill, look = seen(), answer: typeof YES = YES) => provePills([p], { flags: { pills: [answer] }, look: { pills: [look] } }, { width: 1000, height: 1000 }).proofs[0].against ?? false;
  const wrongName = { guess: { drugName: "Tramadol", strength: "50 mg" } };
  expect(held(pill())).toBe(false);
  expect(held(pill(looks(read({ imprintSides: ["2263"], ...wrongName }))))).toBe(true);
  expect(held(pill(looks(read(), read({ colors: ["blue"], colorConfidence: 0.1 }))))).toBe(true);
  expect(held(pill(), seen({ shape: "round", shapeConfidence: 0.2 }))).toBe(true);
  expect(held(pill(), seen(), { ...YES, print: "TEVA 5728" })).toBe(true);
});

it("an answer that fits none of the records speaks against the bottle, whatever pill it was about and however unsure it was", () => {
  const against = (r: PillReading, products: readonly Product[] = [PRODUCT]) => speaksAgainstAll(r, products, "Amoxicillin"), wrongName = { guess: { drugName: "Tramadol", strength: "50 mg" } };
  const blank = { imprintSides: [], imprintConfidence: 0 };
  for (const change of [{ ...blank, ...wrongName }, { imprintSides: ["93"], ...wrongName }, { ...blank, colors: ["blue"], colorConfidence: 0.1 }, { ...blank, shape: "round", shapeConfidence: 0.1 }]) expect(against(read(change as Partial<PillReading>)), JSON.stringify(change)).toBe(true);
  // Half a print or a blank side says nothing against the bottle, and neither does an answer that fits one maker's version.
  for (const change of [blank, { imprintSides: ["93"] }, {}]) expect(against(read(change))).toBe(false);
  const blue = read({ ...blank, colors: ["blue"], colorConfidence: 0.9 });
  expect(against(blue, [PRODUCT, { ...PRODUCT, colors: ["blue"], colorCodes: ["C48333"] } as Product])).toBe(false); expect(against(blue, [])).toBe(false);
});

it("an empty entry in the look at the whole photo is no look", () => {
  const empty = { imprintSides: [], imprintConfidence: 0, colors: [], colorConfidence: 0, shape: "", shapeConfidence: 0 };
  for (const change of [empty, { colorConfidence: 0, shapeConfidence: 0, imprintConfidence: 0 }, { ...empty, shape: "blob", shapeConfidence: 0.9 }]) expect(missingFor(pill(), seen(change as Partial<PillReading>), YES), JSON.stringify(change)).toContain("photo");
  expect(missingFor(pill(), seen({ imprintSides: [], imprintConfidence: 0 }), YES)).not.toContain("photo");
});

it("a piece of the print never counts as the print, however much it says", () => {
  expect(readsWholePrint("93;2263", ["93", "2263"])).toBe(true); expect(readsWholePrint("H;104", ["H", "104"])).toBe(true);
  for (const number of ["104", "474", "221", "244", "107"]) expect(readsWholePrint(`H;${number}`, [number]), number).toBe(false);
  expect(readsWholePrint("229;229", ["229"])).toBe(false); expect(readsWholePrint("229;229", ["229", "229"])).toBe(true);
  for (const sides of [["2263"], ["93"], [], ["226"], ["2264"], ["93", "2264"]]) expect(readsWholePrint("93;2263", sides), sides.join()).toBe(false);
  expect(readsWholePrint("TEVA;5728", ["TEVA"])).toBe(false); expect(readsWholePrint("G;12", ["12"])).toBe(false);
});

it("another medicine's name counts, unless the whole of a long enough print is the record's own", () => {
  const says = (imprintRaw: string, imprintSides: string[], drugName = "Trazodone") => namesAnother(read({ imprintSides, guess: { drugName } }), { ...PRODUCT, imprintRaw } as Product, "Amoxil");
  expect(says("PLIVA;324", ["PLIVA", "324"])).toBe(false); expect(says("93;2263", ["93", "2263"])).toBe(false);
  for (const [raw, sides] of [["93;2263", ["2263"]], ["93;2263", ["93", "2264"]], ["93;2263", []], ["G;12", ["G", "12"]]] as [string, string[]][]) expect(says(raw, sides), sides.join()).toBe(true);
  expect(says("93;2263", ["2263"], "amoxicillin capsule")).toBe(false); expect(says("93;2263", ["2263"], "AMOXIL")).toBe(false);
});

describe("one pill by itself", () => {
  const verdict = (views: PillReading[], result = match()) => proveOnePill(result, views).verdict;
  it("is fine when every photo of it fits", () => {
    expect(verdict([read()])).toBe("MATCH"); expect(verdict([read({ imprintSides: ["93"] }), read({ imprintSides: ["2263"] })])).toBe("MATCH");
  });
  it.each([["no photo", []], ["another print in one photo", [read(), read({ imprintSides: ["TEVA"], imprintConfidence: 0.1 })]], ["another color in one photo", [read(), read({ colors: ["blue"] })]], ["another shape in one photo", [read({ shape: "round" }), read()]],
    ["another medicine's name", [read({ imprintSides: ["2263"], guess: { drugName: "Trazodone" } })]], ["several pills", [read({ multiplePills: true })]], ["no pill", [read(), read({ pillVisible: false })]], ["a missing field", [read({ multiplePills: undefined })]]] as [string, PillReading[]][])("%s: not fine", (_name, views) => { expect(verdict(views)).toBe("UNSURE"); });
  it("a color or shape nobody could see: not fine", () => {
    expect(verdict([read()], match(read({ colorConfidence: 0.4 })))).toBe("UNSURE"); expect(verdict([read()], match(read({ shape: "" })))).toBe("UNSURE");
  });
  it("never softens a red", () => { expect(verdict([], { ...match(), verdict: "MISMATCH" })).toBe("MISMATCH"); });
});
