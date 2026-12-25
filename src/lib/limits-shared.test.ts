// The limits that keep spending bounded, against a database that runs our real scripts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const { getRedis } = vi.hoisted(() => ({ getRedis: vi.fn() }));
vi.mock("@/lib/redis", () => ({ key: (s: string) => `sl:${s}`, getRedis }));
const limits = await import("./rate-limit");
const { allowFailureNote, allowLabelRead, allowRecordLookup, clearRateLimitForTests, consumeCheckLimit, consumePreparationLimit, joinCheck, reserveAiCall, VISITOR_DAY_UNITS } = limits;
beforeEach(() => { clearRateLimitForTests(); getRedis.mockReset().mockReturnValue(null); vi.useFakeTimers({ now: Date.UTC(2026, 11, 25, 1) }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

const everything = async () => [(await consumeCheckLimit("a")).allowed, (await consumePreparationLimit("a")).allowed, await allowLabelRead("a"), await allowRecordLookup("a"), await allowFailureNote("a"), await reserveAiCall(), await joinCheck("ab")];
it("the live site refuses when there is no shared counter, instead of counting alone", async () => {
  expect(await everything()).toEqual(Array(7).fill(true));
  vi.stubEnv("NODE_ENV", "production");
  expect(await everything()).toEqual(Array(7).fill(false));
});
it("refuses when the shared counter can't be reached or answers nonsense", async () => {
  getRedis.mockReturnValue({ eval: vi.fn(async () => { throw new Error("down"); }) });
  expect(await everything()).toEqual(Array(7).fill(false));
  getRedis.mockReturnValue({ eval: vi.fn(async () => null) });
  expect([await reserveAiCall(), await allowLabelRead("a"), await allowRecordLookup("a")]).toEqual([false, false, false]);
});
it("one visitor can't use up the day for everyone", async () => {
  let used = 0;
  for (let hour = 0; hour < 5; hour++, vi.advanceTimersByTime(3_600_000)) for (let i = 0; i < 40; i++) if ((await consumeCheckLimit("greedy")).allowed) used++;
  expect(used).toBe(VISITOR_DAY_UNITS);
  expect((await consumeCheckLimit("greedy")).allowed).toBe(false);
  expect((await consumeCheckLimit("someone-else")).allowed).toBe(true);
});
it("label reads have a daily total for everyone", async () => {
  let used = 0;
  for (let i = 0; i < 600; i++) if (await allowLabelRead(`v${i}`)) used++;
  expect(used).toBe(500);
});
it("AI requests stop at the day's total and start again the next day", async () => {
  vi.stubEnv("DAILY_AI_CALL_CAP", "3");
  expect(await Promise.all([1, 2, 3, 4, 5].map(() => reserveAiCall()))).toEqual([true, true, true, false, false]);
  vi.advanceTimersByTime(86_400_000);
  expect(await reserveAiCall()).toBe(true);
});
it("a refused visitor who keeps asking stops costing database commands", async () => {
  const evaluate = vi.fn(async () => 1);
  getRedis.mockReturnValue({ eval: evaluate });
  for (let i = 0; i < 50; i++) expect(await allowFailureNote("noisy")).toBe(false);
  expect(evaluate).toHaveBeenCalledTimes(1);
});
describe("inside the AI client", () => {
  it("counts every real request, and a used-up day is never retried", async () => {
    vi.useRealTimers();
    vi.stubEnv("ANTHROPIC_API_KEY", "test"); vi.stubEnv("DAILY_AI_CALL_CAP", "1");
    const { toolRead, AiBudgetError, AiUnavailableError } = await import("./ai/client");
    const net = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ id: "m", type: "message", role: "assistant", content: [{ type: "tool_use", id: "t", name: "t", input: { ok: 1 } }], usage: { input_tokens: 1, output_tokens: 1 } }));
    const read = () => toolRead({ image: { mediaType: "image/png", base64: "AA" }, system: "", tool: { name: "t", description: "", input_schema: { type: "object" } }, validate: (v) => v, deadline: Date.now() + 60_000 });
    try {
      expect(await read()).toEqual({ ok: 1 });
      const error = await read().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(AiBudgetError); expect(error).toBeInstanceOf(AiUnavailableError);
      expect(net).toHaveBeenCalledTimes(1);
    } finally { net.mockRestore(); }
  });
});
