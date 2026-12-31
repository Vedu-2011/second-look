import { describe, expect, it } from "vitest";
import type { BottleResult } from "@/lib/bottle/types";
import { clearResultMemoryForTests, getBottleResult, getResult, saveBottleResult, saveResult } from "@/lib/result-store";
import { SAMPLE_RESULTS } from "@/lib/sample-results";

describe("result store", () => {
  it("round trips a result through the seven-day store", async () => {
    clearResultMemoryForTests();
    const source = SAMPLE_RESULTS[0].result;
    const id = await saveResult({ result: source, explanation: { summary: "summary", pharmacyScript: "script" } });
    const stored = await getResult(id);
    expect(stored?.result.verdict).toBe(source.verdict);
    expect(stored?.createdAt).toBeTruthy();
  });
  it("keeps the mark of an odd reading, so the next photo of the bottle knows it was no proof", async () => {
    const { result } = SAMPLE_RESULTS[0], box = { x: 0, y: 0, width: 0.1, height: 0.1 };
    const bottle = { kind: "bottle", label: result.label, decision: { verdict: "UNSURE", title: "", instruction: "", matched: 0, unreadable: 1, flagged: [] }, image: { width: 1, height: 1 }, labels: [], timings: {}, usage: [],
      pills: [{ number: 1, box, result: { ...result, pill: { ...result.pill, unclear: true, odd: true } } }, { number: 2, box, result }] } as unknown as BottleResult;
    const id = await saveBottleResult(bottle), [marked, plain] = (await getBottleResult(id))!.result.pills;
    expect(marked.result.pill).toMatchObject({ unclear: true, odd: true }); expect(plain.result.pill).not.toHaveProperty("unclear");
  });
  it("keeps where no look saw a pill, and what is open without it", async () => {
    const { result } = SAMPLE_RESULTS[0], box = { x: 0, y: 0, width: 0.1, height: 0.1 }, earlier = { red: false, question: false, unread: true, blank: 2, pills: 5, without: { blank: 0, pills: 4 } };
    const bottle = { kind: "bottle", label: result.label, decision: { verdict: "UNSURE", title: "", instruction: "", matched: 0, unreadable: 1, flagged: [] }, image: { width: 1, height: 1 }, labels: [], timings: {}, usage: [], earlier,
      pills: [{ number: 1, box, result, noPill: true }, { number: 2, box, result }], clumps: [{ kind: "touching", box, noPill: true }, { kind: "touching", box }] } as unknown as BottleResult;
    const kept = (await getBottleResult(await saveBottleResult(bottle)))!.result;
    expect(kept.pills.map((p) => p.noPill)).toEqual([true, undefined]); expect(kept.clumps?.map((c) => c.noPill)).toEqual([true, undefined]); expect(kept.earlier).toMatchObject(earlier);
  });
});
