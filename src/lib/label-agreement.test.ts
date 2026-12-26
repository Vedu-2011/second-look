// A label carries two names for its medicine: the words, and the NDC number. When they name two medicines nobody can say
// what should be in the bottle, so nothing may "match". The FDA records are real recorded ones; the labels are made up.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DrugConcept, Product } from "@/lib/fda/types";
import type { DrugGroup } from "@/lib/fda/rxnav";
import type { BottleDecision } from "./bottle/types";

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
    ["no strength", { drugName: "metformin" }],
    ["no name", {}],
  ])("agree: %s", async (_name, label) => {
    expect(await labelDoubt({ ndc: "70010-065-01", ...label, confidence: sure }, metformin, metforminGroup)).toBeNull();
    expect(resolves).not.toHaveBeenCalled();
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
  it("an NDC that was hardly read, with no name beside it, is no proof", async () => {
    expect(await labelDoubt({ ndc: "70010-065-01", confidence: { ...sure, ndc: 0.1 } }, metformin, metforminGroup)).toMatch(/couldn't read/);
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
