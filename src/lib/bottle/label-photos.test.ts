// Several photos of one label: a photo that hardly could be read, or one that is still being read, still counts.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LabelReading } from "@/lib/verdict-engine";
import { labelSummary, mergeLabelReadings } from "./label-merge";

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
    const { label, conflicts } = mergeLabelReadings([front, { drugName: "Warfarin", confidence: faint }], { drugName: 1 });
    expect(conflicts).toEqual([]); expect(label).toMatchObject({ drugName: "Warfarin", confidence: { drugName: 0.5 } });
  });
  it("the options keep the order of the photos, sure or not", () => {
    const { conflicts } = mergeLabelReadings([{ drugName: "Warfarin", confidence: faint }, front]);
    expect(conflicts[0].options.map((o) => o.value)).toEqual(["Warfarin", "Metformin HCl"]);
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
