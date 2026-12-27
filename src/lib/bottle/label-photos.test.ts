// Several photos of one label: a photo that hardly could be read, or one that is still being read, still counts.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LabelReading } from "@/lib/verdict-engine";
import { keptChoices, labelSummary, mergeLabelReadings, type KeyField } from "./label-merge";

const { redis } = vi.hoisted(() => ({ redis: { on: false, down: false, hash: {} as Record<string, Record<string, unknown>>, value: {} as Record<string, unknown> } }));
vi.mock("@/lib/redis", () => {
  const up = <T,>(answer: () => T) => async () => { if (redis.down) throw new Error("down"); return answer(); };
  return { key: (v: string) => `sl:${v}`, getRedis: () => !redis.on ? null : {
    hset: (n: string, v: Record<string, unknown>) => up(() => { redis.hash[n] = { ...redis.hash[n], ...v }; })(), expire: up(() => 1), hgetall: (n: string) => up(() => redis.hash[n] ?? null)(),
    set: (n: string, v: unknown) => up(() => { redis.value[n] = v; })(), get: (n: string) => up(() => redis.value[n] ?? null)(),
  } };
});
const { clearLabelSessionsForTests, getLabelSession, noteLabelPart, saveLabelSession } = await import("@/lib/result-store");

const sure = { drugName: 0.9, strength: 0.9, ndc: 0.9, form: 0.9 }, faint = { drugName: 0.5, strength: 0.5, ndc: 0.5, form: 0.5 };
const front: LabelReading = { drugName: "Metformin HCl", strength: "1,000 mg", ndc: "70010-065-01", form: "tablet", isPrescriptionLabel: true, confidence: sure };
const merge = (...more: LabelReading[]) => mergeLabelReadings([front, ...more]);
const fields = (m: ReturnType<typeof merge>) => m.conflicts.map((c) => c.field);

describe("merging", () => {
  it("a faint reading that names something else is a question, not nothing", () => {
    expect(fields(merge({ drugName: "Warfarin", strength: "5 mg", ndc: "0093-1712", confidence: faint }))).toEqual(["drugName", "strength", "ndc"]);
    expect(fields(merge({ drugName: "Warfarin", confidence: { ...faint, drugName: 0 } }))).toEqual(["drugName"]);
  });
  it("a faint reading that is only cut short is no question", () => {
    expect(fields(merge({ drugName: "METFOR", strength: "1,000", ndc: "065-01", confidence: faint }))).toEqual([]);
    expect(labelSummary(merge({ drugName: "METFOR", strength: "1,000", ndc: "065-01", confidence: faint }).label)).toBe(labelSummary(front));
  });
  it("picking the faint one keeps it faint", () => {
    const { label, conflicts } = mergeLabelReadings([front, { drugName: "Warfarin", confidence: faint }], { drugName: "Warfarin" });
    expect(conflicts).toEqual([]); expect(label).toMatchObject({ drugName: "Warfarin", confidence: { drugName: 0.5 } });
  });
  it("the options keep the order of the photos, sure or not", () => {
    const { conflicts } = mergeLabelReadings([{ drugName: "Warfarin", confidence: faint }, front]);
    expect(conflicts[0].options.map((o) => o.value)).toEqual(["Warfarin", "Metformin HCl"]);
  });
  const two = (field: "drugName" | "strength", a: string, b: string) => fields(mergeLabelReadings([{ [field]: a, confidence: sure }, { [field]: b, confidence: sure }]));
  it.each([["5-325 mg", "7.5-325 mg"], ["5 mg tablet", "2.5 mg tablet"], ["2.5-325", "5-325"], ["12.5-20 mg", "5-20 mg"], ["37.5-25 mg", "25 mg"], ["1 mg tab", "1,000 mg tab"], ["1.5%", "5%"], ["325 mg", "5-325 mg"]])("two strengths are a question: %s and %s", (a, b) => {
    expect(two("strength", a, b)).toEqual(["strength"]); expect(two("strength", b, a)).toEqual(["strength"]);
  });
  it.each([["5-325 mg", "5 mg-325 mg"], ["1 g", "1,000 mg tablet"], ["500", "500 mg"], ["250 mg/5 mL", "250 mg"], ["20-12.5 mg", "12.5 mg / 20 mg"], ["0.5%", "0.5 %"]])("one strength written two ways is none: %s and %s", (a, b) => {
    expect(two("strength", a, b)).toEqual([]); expect(two("strength", b, a)).toEqual([]);
  });
  it.each([["Lisinopril", "Lisinopril-hydrochlorothiazide"], ["Metformin", "Glipizide / metformin"], ["Metformin", "Metformin ER"], ["Warfarin 5 mg", "Warfarin 2.5 mg"], ["Warfarin 5", "Warfarin 2.5"]])("a name that says more is a question: %s and %s", (a, b) => {
    expect(two("drugName", a, b)).toEqual(["drugName"]); expect(two("drugName", b, a)).toEqual(["drugName"]);
  });
  it.each([["Metformin", "Metformin HCl"], ["Metformin", "METFORMIN HYDROCHLORIDE TABLETS USP"], ["Metoprolol", "Metoprolol tartrate"], ["Metformin", "Metformin 500 mg"]])("the same name in full is none: %s and %s", (a, b) => {
    expect(two("drugName", a, b)).toEqual([]); expect(two("drugName", b, a)).toEqual([]);
  });
  // The person picks a value, not a place: a third photo may change which readings are options, and their order.
  const picks: [KeyField, string, string][] = [["strength", "250 mg", "500 mg"], ["drugName", "Ampicillin", "Amoxicillin"], ["ndc", "0093-2263", "0781-2020"]];
  const both = [sure, faint];
  it.each(picks)("a pick of the %s stays that value, or is asked again, whatever a later photo says", (field, a, b) => {
    let kept = 0;
    for (const one of both) for (const two of both) for (const three of both) for (const [x, y] of [[a, b], [b, a]]) for (const third of [a, b, field === "strength" ? "125 mg" : field === "ndc" ? "0555-0033" : "Cephalexin"]) for (const pick of [a, b]) {
      const before: LabelReading[] = [{ [field]: x, confidence: one }, { [field]: y, confidence: two }];
      if (!mergeLabelReadings(before).conflicts.length) continue;
      const { label, conflicts } = mergeLabelReadings([...before, { [field]: third, confidence: three }], { [field]: pick });
      if (conflicts.length) expect(label[field]).toBeUndefined(); else { expect(label[field]).toBe(pick); kept++; }
    }
    expect(kept).toBeGreaterThan(50);
  });
  it("on the page a pick stays while the options are the same ones, in any order, and is asked again once they change", () => {
    const ask = (...values: string[]) => [{ field: "strength" as const, options: values.map((value, i) => ({ value, photos: [i] })) }];
    expect(keptChoices({ strength: "250 mg" }, ask("250 mg", "500 mg"), ask("500 mg", "250 mg"))).toEqual({ strength: "250 mg" });
    expect(keptChoices({ strength: "250 mg" }, ask("250 mg", "500 mg"), ask("250 mg", "500 mg", "125 mg"))).toEqual({});
    expect(keptChoices({ strength: "250 mg" }, ask("250 mg", "500 mg"), [])).toEqual({});
  });
  it("a pick that no photo shows is no pick", () => {
    expect(fields(mergeLabelReadings([front, { drugName: "Warfarin", confidence: sure }], { drugName: "Lisinopril" }))).toEqual(["drugName"]);
    expect(fields(mergeLabelReadings([front, { drugName: "Warfarin", confidence: sure }], { drugName: 1 as unknown as string }))).toEqual(["drugName"]);
    expect(fields(mergeLabelReadings([front, front], { drugName: "Warfarin" }))).toEqual(["drugName"]);
  });
  it.each([["Metformin", "Glyburide / metformin"], ["Metformin", "Metformin ER"], ["Losartan", "Losartan-hydrochlorothiazide"]])("a faint name that says less is a question: %s beside %s", (weak, whole) => {
    expect(fields(mergeLabelReadings([{ drugName: weak, confidence: faint }, { drugName: whole, confidence: sure }]))).toEqual(["drugName"]);
  });
  it("without any sure reading it stays the strongest faint one", () => {
    expect(mergeLabelReadings([{ drugName: "Warfarin", confidence: faint }, { drugName: "Metformin", confidence: { ...faint, drugName: 0.52 } }])).toMatchObject({ conflicts: [], missing: ["drugName", "strength", "ndc"], label: { drugName: "Metformin" } });
  });
  it("two forms are both kept, the same one twice is one, and an odd answer stays odd", () => {
    expect(merge({ form: "capsule", confidence: faint }).label.form).toBe("tablet / capsule");
    expect(merge({ form: "Tablet", confidence: sure }).label.form).toBe("Tablet");
    expect(merge({ unclear: true, confidence: sure }).label.unclear).toBe(true); expect(merge({ confidence: sure }).label.unclear).toBeUndefined();
  });
});

describe.each([false, true])("kept on the server (database: %s)", (on) => {
  let id = "";
  const token = "a".repeat(64), side: LabelReading = { ...front, drugName: "Warfarin" };
  beforeEach(async () => { clearLabelSessionsForTests(); redis.on = on; redis.down = false; redis.hash = {}; redis.value = {}; id = crypto.randomUUID(); await saveLabelSession(id, front, token); });
  it("two photos read at the same moment are both kept", async () => {
    const at = Date.now();
    await Promise.all(["b", "c"].map((part) => noteLabelPart(id, { id: part, at })));
    expect(await getLabelSession(id)).toMatchObject({ pending: 2, readings: [front] });
    await Promise.all([noteLabelPart(id, { id: "b", at: at + 5, reading: side }), noteLabelPart(id, { id: "c", at: at + 6, reading: front })]);
    expect(await getLabelSession(id)).toMatchObject({ pending: 0, readings: [front, side, front] });
  });
  it("one that failed, or never ended, is not waited for", async () => {
    await noteLabelPart(id, { id: "b", at: Date.now(), failed: true }); await noteLabelPart(id, { id: "c", at: Date.now() - 80_000 });
    expect(await getLabelSession(id)).toMatchObject({ pending: 0, readings: [front] });
  });
  if (on) it("what another server read counts, and nothing is known while the database is down", async () => {
    redis.hash[`sl:label-parts:${id}`].z = { id: "z", at: Date.now() + 9, reading: side };
    expect((await getLabelSession(id))?.readings).toEqual([front, side]);
    redis.down = true; expect(await getLabelSession(id)).toBeNull(); expect(await noteLabelPart(id, { id: "b", at: 1 })).toBeNull();
  });
});
