// A label carries two names for its medicine: the words, and the NDC number. When they name two medicines nobody can say
// what should be in the bottle, so nothing may "match". The FDA records are real recorded ones; the labels are made up.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DrugConcept, Product } from "@/lib/fda/types";
import type { DrugGroup } from "@/lib/fda/rxnav";
import type { BottleDecision } from "./bottle/types";
import type { LabelReading } from "./verdict-engine";

const resolves = vi.hoisted(() => vi.fn<(term: string) => Promise<unknown>>());
vi.mock("@/lib/redis", () => ({ getRedis: () => null, key: (v: string) => "sl:" + v }));
vi.mock("@/lib/fda/rxnav", async (original) => ({ ...(await original<typeof import("@/lib/fda/rxnav")>()), approximateTerm: resolves }));
const { labelDoubt, withLabelDoubt } = await import("./label-agreement");
const real = (await import("@/lib/fda/__fixtures__/real-demo.json")).default as unknown as { products: Record<string, Product>; groups: Record<string, DrugGroup> };
const [metformin, amoxicillin, advil] = ["70010-065", "0093-2263", "0573-0169"].map((ndc) => real.products[ndc]);
const [metforminGroup, amoxicillinGroup, ibuprofenGroup] = ["861004", "308192", "731533"].map((id) => real.groups[id]);
const concept = (name: string): DrugConcept => ({ rxcui: "1", name, tty: "SCD" });
const named = (title: string, name = title): [Product, DrugGroup] => [{ ...metformin, title, brand: undefined }, { generic: concept(name), members: [concept(name)], products: [] }];
const sure = { drugName: 0.95, strength: 0.95, ndc: 0.95, form: 0.95 };
beforeEach(() => { resolves.mockReset(); resolves.mockResolvedValue(null); });

describe("the label's name and its NDC", () => {
  it.each([
    ["the same words", { drugName: "Metformin", strength: "1000 mg" }],
    ["a salt, cut short, and a comma", { drugName: "METFORMIN HCL TABS", strength: "1,000 MG" }],
    ["another unit", { drugName: "Metformin hydrochloride", strength: "1 g" }],
    ["strength inside the name", { drugName: "metformin hydrochloride 1000 mg" }],
    ["a brand of it", { drugName: "Glucophage", strength: "1000 mg" }],
    ["no name", { strength: "1000 mg" }],
  ])("agree: %s", async (_name, label) => {
    expect(await labelDoubt({ ndc: "70010-065-01", ...label, confidence: sure }, metformin, metforminGroup)).toBeNull();
    expect(resolves).not.toHaveBeenCalled();
  });
  // A break-in round found that a half answer from the FDA lookup (status 200, no name in it) switched this check off.
  it.each([["the same medicine", { drugName: "Metformin", strength: "1000 mg" }], ["another medicine", { drugName: "Lisinopril", strength: "10 mg" }], ["no name", { strength: "1000 mg" }]])("a number whose record came back without a name says nothing: %s", async (_name, label) => {
    for (const group of [metforminGroup, null]) expect(await labelDoubt({ ndc: "70010-065-01", ...label, confidence: sure }, { ...metformin, title: undefined }, group)).toMatch(/couldn't look up/);
  });
  it("agree when the bottle says a store name and the FDA record says the medicine", async () => {
    expect(await labelDoubt({ ndc: "0573-0169", drugName: "Ibuprofen", strength: "200 mg" }, advil, ibuprofenGroup)).toBeNull();
    expect(await labelDoubt({ ndc: "0573-0169", drugName: "Advil", strength: "200 mg" }, advil, ibuprofenGroup)).toBeNull();
  });
  it("short names are looked up", async () => {
    const pair = named("Hydrochlorothiazide 12.5 mg / lisinopril 20 mg");
    resolves.mockResolvedValue(concept("hydrochlorothiazide 12.5 MG / lisinopril 20 MG Oral Tablet"));
    expect(await labelDoubt({ ndc: "1", drugName: "Lisinopril-HCTZ", strength: "20-12.5 mg" }, ...pair)).toBeNull();
    expect(resolves).toHaveBeenCalledTimes(1);
  });
  it.each([
    ["another medicine", { drugName: "Amoxicillin", strength: "500 mg" }, "amoxicillin 500 MG Oral Tablet"],
    ["another medicine in the same strength", { drugName: "Metronidazole", strength: "1000 mg" }, "metronidazole 1000 MG Oral Tablet"],
    ["another strength", { drugName: "Metformin", strength: "500 mg" }, "metformin hydrochloride 500 MG Oral Tablet"],
    ["another strength that the lookup rounds to this one", { drugName: "Metformin", strength: "850 mg" }, "metformin hydrochloride 1000 MG Oral Tablet"],
    ["ten times the strength", { drugName: "Metformin", strength: "100 mg" }, "metformin hydrochloride 1000 MG Oral Tablet"],
    ["a name nobody knows", { drugName: "Zzyzx", strength: "1000 mg" }, null],
    ["the slow kind of it", { drugName: "Metformin ER", strength: "1000 mg" }, "24 HR metformin hydrochloride 1000 MG Extended Release Oral Tablet"],
  ])("don't agree: %s", async (_name, label, found) => {
    resolves.mockResolvedValue(found ? concept(found) : null);
    expect(await labelDoubt({ ndc: "70010-065-01", ...label, confidence: { ...sure, ndc: 0.1 } }, metformin, metforminGroup)).toMatch(/don't agree/);
    expect(await labelDoubt({ ndc: "70010-065-01", ...label }, metformin, metforminGroup)).toMatch(/don't agree/);
  });
  it.each([
    ["a bare number in the name", { drugName: "Metformin 500" }],
    ["a bare number inside the name", { drugName: "Metformin HCl 500 Tablet" }],
    ["a number stuck to the name", { drugName: "Metformin500" }],
    ["a smudged strength", { drugName: "Metformin", strength: "500 mg", confidence: { ...sure, strength: 0.5 } }],
    ["a plural unit", { drugName: "Metformin", strength: "500mgs" }],
    ["a unit stuck to the form", { drugName: "Metformin", strength: "500MGTAB" }],
    ["another kind of unit", { drugName: "Metformin", strength: "1000 units" }],
    ["a strength without a name", { strength: "500 mg" }],
    ["a strength with only the form for a name", { drugName: "Tablets", strength: "500 mg" }],
    ["a smudged name", { drugName: "Amoxicillin", confidence: { ...sure, drugName: 0.4 } }],
    ["a name in another alphabet", { drugName: "Амоксициллин", strength: "1000 mg" }],
    ["the late kind", { drugName: "Metformin DR", strength: "1000 mg" }],
    ["the slow kind in the form", { drugName: "Metformin", strength: "1000 mg", form: "extended-release tablet" }],
    ["the slow kind in full", { drugName: "Metformin extended release", strength: "1000 mg" }],
  ])("don't agree: %s", async (_name, label: LabelReading) => {
    resolves.mockResolvedValue(/amox|\u0410/i.test(label.drugName ?? "") ? null : concept("metformin hydrochloride 1000 MG Oral Tablet"));
    expect(await labelDoubt({ ndc: "70010-065-01", confidence: sure, ...label }, metformin, metforminGroup)).toMatch(/don't agree/);
  });
  it.each([
    ["the late kind", named("Omeprazole 20 mg", "omeprazole 20 MG Delayed Release Oral Capsule"), { drugName: "Omeprazole DR", strength: "20 mg", form: "delayed-release capsule" }],
    ["the slow kind", named("Metoprolol succinate 50 mg", "24 HR metoprolol succinate 50 MG Extended Release Oral Tablet"), { drugName: "Metoprolol Succinate ER", strength: "50 mg" }],
    ["units", named("Ergocalciferol 50,000 units", "ergocalciferol 50000 UNT Oral Capsule"), { drugName: "Ergocalciferol", strength: "50,000 units" }],
    ["mEq", named("Potassium chloride 10 mEq"), { drugName: "Potassium chloride", strength: "10 mEq" }],
  ] as const)("agree: %s", async (_name, [product, group], label) => {
    expect(await labelDoubt({ ndc: "1", ...label, confidence: sure }, product, group)).toBeNull();
  });
  it("without an NDC, the record that was found must have the label's own strength", async () => {
    const label = { drugName: "Metformin", strength: "1000 mg", confidence: sure };
    expect(await labelDoubt(label, null, metforminGroup)).toBeNull();
    expect(await labelDoubt({ ...label, strength: "850 mg" }, null, metforminGroup)).toMatch(/exact strength/);
    expect(await labelDoubt({ ...label, drugName: "Metformin ER" }, null, metforminGroup)).toMatch(/exact strength/);
    expect(await labelDoubt({ ...label, confidence: { ...sure, strength: 0.4 } }, null, metforminGroup)).toMatch(/couldn't read the strength/);
  });
  it("without an NDC, the record that was found must also have the label's name and form", async () => {
    const label = { drugName: "Metformin", strength: "1000 mg", form: "tablet", confidence: sure };
    expect(await labelDoubt(label, null, metforminGroup)).toBeNull();
    for (const drugName of ["Metoprolol", "Glipizide and metformin", undefined]) expect(await labelDoubt({ ...label, drugName }, null, metforminGroup), String(drugName)).toMatch(/exact medicine name/);
    expect(await labelDoubt({ ...label, strength: undefined }, null, metforminGroup)).toMatch(/strength/);
    expect(await labelDoubt({ ...label, form: "capsule" }, null, metforminGroup)).toMatch(/comes as/);
  });
  it.each([
    ["half of two strengths", "acetaminophen 325 MG / hydrocodone bitartrate 10 MG Oral Tablet", { drugName: "Hydrocodone-acetaminophen", strength: "325 mg" }, /exact strength/],
    ["the other half", "hydrochlorothiazide 12.5 MG / losartan potassium 100 MG Oral Tablet", { drugName: "Losartan-hydrochlorothiazide", strength: "12.5 mg" }, /exact strength/],
    ["both", "acetaminophen 325 MG / hydrocodone bitartrate 10 MG Oral Tablet", { drugName: "Hydrocodone-acetaminophen", strength: "10-325 mg" }, null],
    ["twice a day, not once", "24 HR bupropion hydrochloride 150 MG Extended Release Oral Tablet", { drugName: "Bupropion SR", strength: "150 mg" }, /exact strength/],
    ["once a day, not twice", "12 HR bupropion hydrochloride 150 MG Extended Release Oral Tablet", { drugName: "Bupropion XL", strength: "150 mg" }, /exact strength/],
    ["the hours in numbers", "12 HR bupropion hydrochloride 150 MG Extended Release Oral Tablet", { drugName: "Bupropion ER 24HR", strength: "150 mg" }, /exact strength/],
    ["the same hours", "12 HR bupropion hydrochloride 150 MG Extended Release Oral Tablet", { drugName: "Bupropion SR 12 hour", strength: "150 mg" }, null],
    ["slow, no hours", "24 HR bupropion hydrochloride 150 MG Extended Release Oral Tablet", { drugName: "Bupropion ER", strength: "150 mg" }, null],
    ["a slow record for a plain label", "24 HR metformin hydrochloride 1000 MG Extended Release Oral Tablet", { drugName: "Metformin", strength: "1000 mg" }, /special kind/],
    ["a chewable record for a plain label", "aspirin 81 MG Chewable Tablet", { drugName: "Aspirin", strength: "81 mg" }, /special kind/],
    ["the kind is in the form", "aspirin 81 MG Chewable Tablet", { drugName: "Aspirin", strength: "81 mg", form: "chewable tablet" }, null],
  ] as const)("without an NDC, strengths and kind have to be the record's: %s", async (_name, record, label, doubt) => {
    const said = await labelDoubt({ ...label, confidence: sure }, null, named(record)[1]);
    if (doubt) expect(said).toMatch(doubt); else expect(said).toBeNull();
  });
  it("with an NDC, twice a day is not once a day either", async () => {
    const record = named("Bupropion hydrochloride 150 mg", "24 HR bupropion hydrochloride 150 MG Extended Release Oral Tablet");
    expect(await labelDoubt({ ndc: "1", drugName: "Bupropion SR", strength: "150 mg", confidence: sure }, ...record)).toMatch(/don't agree/);
    expect(await labelDoubt({ ndc: "1", drugName: "Bupropion XL", strength: "150 mg", confidence: sure }, ...record)).toBeNull();
  });
  it("don't agree when the NDC's medicine has one more ingredient, or another salt", async () => {
    resolves.mockResolvedValueOnce(concept("lisinopril 20 MG Oral Tablet"));
    expect(await labelDoubt({ ndc: "1", drugName: "Lisinopril", strength: "20 mg" }, ...named("Hydrochlorothiazide 12.5 mg / lisinopril 20 mg"))).toMatch(/don't agree/);
    resolves.mockResolvedValueOnce(concept("24 HR metoprolol succinate 50 MG Extended Release Oral Tablet"));
    expect(await labelDoubt({ ndc: "1", drugName: "Metoprolol succinate", strength: "50 mg" }, ...named("Metoprolol tartrate 50 mg"))).toMatch(/don't agree/);
  });
  it("a failed lookup is a doubt too, never an agreement", async () => {
    resolves.mockRejectedValue(new Error("offline"));
    expect(await labelDoubt({ ndc: "1", drugName: "Amox", strength: "1000 mg" }, metformin, metforminGroup)).toMatch(/don't agree/);
  });
  it.each([
    ["no name beside it", {}],
    ["only a name", { drugName: "Metformin" }],
    ["a name and a strength that agree", { drugName: "Metformin", strength: "1000 mg", form: "tablet" }],
  ])("an NDC that was hardly read is no proof: %s", async (_name, label) => {
    expect(await labelDoubt({ ndc: "70010-065-01", ...label, confidence: { ...sure, ndc: 0.54 } }, metformin, metforminGroup)).toMatch(/couldn't read the NDC/);
    expect(await labelDoubt({ ndc: "70010-065-01", ...label, confidence: { ...sure, ndc: 0.1 } }, { ...metformin, title: undefined }, metforminGroup)).toMatch(/couldn't read the NDC/);
  });
  it.each([
    ["a capsule", { form: "capsule" }], ["a chewable tablet", { form: "chewable tablet" }], ["a liquid", { form: "oral solution", strength: "1000 mg/5 mL" }],
    ["a capsule in the name", { drugName: "Metformin caps" }], ["a softgel", { form: "softgel" }], ["one that melts", { drugName: "Metformin ODT" }],
    ["modified release", { form: "modified release tablet" }], ["long acting", { form: "long-acting tablet" }], ["controlled release", { drugName: "Metformin controlled-release" }],
    ["the slow kind in the strength", { strength: "1000 mg ER" }],
    ["micrograms with their sign", { strength: "1000 \u00b5g" }], ["micrograms with the Greek letter", { strength: "1000 \u03bcg" }], ["micrograms in full", { strength: "1000 micrograms" }],
    ["a unit we can't compare", { strength: "1000 ng" }], ["units, cut short", { strength: "1000 U" }], ["mmol", { strength: "1000 mmol" }], ["half of one", { strength: "half tablet" }],
    ["a liquid's strength", { strength: "1000 mg/5 mL", form: "tablet" }], ["millilitres", { strength: "1000 milliliters" }], ["another strength in the form box", { strength: undefined, form: "500 mg tablet" }],
    ["another strength before the hours", { drugName: "Metformin 500 24HR" }], ["slow, cut short to SA", { form: "tablet, SA" }],
    ["a strength in words", { strength: "five hundred mg" }], ["wide letters", { strength: "\uff15\uff10\uff10 \uff4d\uff47" }],
  ])("don't agree, the record is a plain 1000 mg tablet: %s", async (_name, label) => {
    resolves.mockResolvedValue(concept("metformin hydrochloride 1000 MG Oral Tablet"));
    expect(await labelDoubt({ ndc: "70010-065-01", drugName: "Metformin", strength: "1000 mg", confidence: sure, ...label }, metformin, metforminGroup)).toMatch(/don't agree/);
  });
  it.each([
    ["caplet", metformin, metforminGroup, { drugName: "Metformin caplet", strength: "1000 milligrams", form: "film-coated caplet" }],
    ["softgel", amoxicillin, { ...amoxicillinGroup, generic: concept("amoxicillin 500 MG Oral Capsule") }, { drugName: "Amoxicillin", strength: "500 mg", form: "softgel" }],
    ["hours after the strength", ...named("Metoprolol succinate 50 mg", "24 HR metoprolol succinate 50 MG Extended Release Oral Tablet"), { drugName: "Metoprolol succinate ER 50 24HR", strength: "50 mg" }],
    ["a pill", metformin, metforminGroup, { drugName: "Metformin", strength: "1000 mg", form: "oral pill" }],
    ["under the tongue", ...named("Nitroglycerin 0.4 mg", "nitroglycerin 0.4 MG Sublingual Tablet"), { drugName: "Nitroglycerin", strength: "0.4 mg", form: "SL tablet" }],
  ] as const)("agree: %s", async (_name, product, group, label) => {
    expect(await labelDoubt({ ndc: "1", ...label, confidence: sure }, product, group)).toBeNull();
  });
  // Two strengths of one medicine often differ by a digit in the NDC, so a strength nobody read is a check that was never made.
  it.each([["none", {}], ["only words", { strength: "extra strength" }], ["hardly read", { strength: "1000 mg", confidence: { ...sure, strength: 0.5 } }]])("a strength on the label that wasn't read is a doubt: %s", async (_name, label) => {
    expect(await labelDoubt({ ndc: "70010-065-01", drugName: "Metformin", confidence: sure, ...label }, metformin, metforminGroup)).toMatch(/couldn't read the strength/);
  });
  it.each(["suppository", "patch", "inhaler", "wafer"])("a form we don't know is a doubt: %s", async (form) => {
    expect(await labelDoubt({ ndc: "70010-065-01", drugName: "Metformin", strength: "1000 mg", form, confidence: sure }, metformin, metforminGroup)).toMatch(/comes as/);
  });
  it.each(["sublingual tablet", "SL tab", "buccal tablet", "effervescent tablet", "tablet / capsule"])("another kind or two forms: %s", async (form) => {
    expect(await labelDoubt({ ndc: "70010-065-01", drugName: "Metformin", strength: "1000 mg", form, confidence: sure }, metformin, metforminGroup)).toMatch(/don't agree/);
  });
  it("two forms without an NDC, and an answer with more in it than we asked for", async () => {
    expect(await labelDoubt({ drugName: "Metformin", strength: "1000 mg", form: "tablet / capsule" }, null, metforminGroup)).toMatch(/comes as/);
    expect(await labelDoubt({ ndc: "70010-065-01", drugName: "Metformin", strength: "1000 mg", unclear: true, confidence: sure }, metformin, metforminGroup)).toMatch(/make sense/);
  });
  it("without a product from the NDC there is nothing to compare", async () => {
    expect(await labelDoubt({ drugName: "Amoxicillin", strength: "500 mg" }, null, amoxicillinGroup)).toBeNull();
    expect(await labelDoubt({ ndc: "0093-2263-01", drugName: "Amoxicillin", strength: "500 mg" }, amoxicillin, amoxicillinGroup)).toBeNull();
  });
});

describe("the bottle's answer when the label is in doubt", () => {
  const decision = (verdict: BottleDecision["verdict"]): BottleDecision => ({ verdict, title: "t", instruction: "i", matched: 0, unreadable: 0, flagged: [] });
  it.each(["MATCH", "LOOKS_RIGHT", "UNSURE", "FACE_DOWN"] as const)("%s becomes a question about the label", (verdict) => {
    expect(withLabelDoubt(decision(verdict), "why")).toMatchObject({ verdict: "UNSURE", title: "We can't be sure what your label says.", instruction: "why" });
  });
  it.each(["MISMATCH", "WARNING"] as const)("%s stays", (verdict) => { expect(withLabelDoubt(decision(verdict), "why")).toEqual(decision(verdict)); });
  it("no doubt, no change", () => { expect(withLabelDoubt(decision("MATCH"), null)).toEqual(decision("MATCH")); });
});
