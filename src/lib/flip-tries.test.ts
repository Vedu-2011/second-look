// The same first photo continued more than once: what any of those tries saw counts in all of them.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CheckResult } from "./check-service";
import { SAMPLE_RESULTS } from "./sample-results";

type Store = Record<string, Record<string, unknown>>;
const { redis } = vi.hoisted(() => ({ redis: { on: false, down: false, store: {} as Record<string, Record<string, unknown>> } }));
vi.mock("./redis", () => ({
  key: (name: string) => `sl:${name}`,
  getRedis: () => !redis.on ? null : {
    hset: async (name: string, value: Record<string, unknown>) => { if (redis.down) throw new Error("down"); (redis.store as Store)[name] = { ...redis.store[name], ...value }; },
    expire: async () => 1, hgetall: async (name: string) => redis.store[name],
  },
}));
const { startTry } = await import("./flip-tries");
const { noteFlip } = await import("./flip-store");
const { finishPhotoCheck } = await import("./photo-check");

const as = (verdict: CheckResult["verdict"]): CheckResult => ({ ...SAMPLE_RESULTS[0].result, verdict });
let id = "";
beforeEach(() => { id = crypto.randomUUID(); redis.on = false; redis.down = false; redis.store = {}; });
afterEach(() => { vi.useRealTimers(); });
const tryOnce = async (verdict: CheckResult["verdict"], withPhoto = true) => (await startTry(id, withPhoto).then((t) => t.settle(as(verdict))));

it("one try alone keeps its answer", async () => {
  for (const verdict of ["MATCH", "MISMATCH", "UNSURE"] as const) { id = crypto.randomUUID(); expect((await tryOnce(verdict)).verdict).toBe(verdict); }
});
it("a red from another photo stays, whatever comes after it", async () => {
  await tryOnce("MISMATCH");
  expect((await tryOnce("MATCH")).verdict).toBe("MISMATCH");
  expect((await tryOnce("MATCH", false)).verdict).toBe("MISMATCH");
  expect((await tryOnce("UNSURE")).verdict).toBe("MISMATCH");
});
it("a doubt stays a doubt", async () => {
  await tryOnce("UNSURE");
  const later = await tryOnce("MATCH");
  expect(later).toMatchObject({ verdict: "UNSURE", matchedProduct: null });
  expect((await tryOnce("MATCH")).verdict).toBe("UNSURE");
  expect((await tryOnce("MISMATCH")).verdict).toBe("MISMATCH");
});
it("two at the same moment: neither is fine before the other has ended", async () => {
  const [a, b] = await Promise.all([startTry(id, true), startTry(id, true)]);
  expect((await a.settle(as("MATCH"))).verdict).toBe("UNSURE");
  expect((await b.settle(as("MISMATCH"))).verdict).toBe("MISMATCH");
});
it("a photo that got lost: skipping it is no way out, a new photo is", async () => {
  await (await startTry(id, true)).lost();
  expect((await tryOnce("MATCH", false)).verdict).toBe("UNSURE");
  id = crypto.randomUUID();
  await (await startTry(id, true)).lost();
  expect((await tryOnce("MATCH")).verdict).toBe("MATCH");
});
it("a try that never ended counts as lost after a while", async () => {
  vi.useFakeTimers();
  await startTry(id, true);
  vi.advanceTimersByTime(80_000);
  expect((await tryOnce("MATCH", false)).verdict).toBe("UNSURE");
});
it("an answer that was already given is not lost when something later fails", async () => {
  const first = await startTry(id, true); await first.settle(as("MATCH")); await first.lost();
  expect((await tryOnce("MATCH", false)).verdict).toBe("MATCH");
});
it("another server's red counts, and nothing is fine when the database doesn't answer", async () => {
  redis.on = true;
  redis.store[`sl:flip-notes:${id}`] = { other: { try: "other", at: Date.now(), end: "red", red: as("MISMATCH") } };
  expect((await tryOnce("MATCH")).verdict).toBe("MISMATCH");
  id = crypto.randomUUID(); redis.down = true;
  expect((await tryOnce("MATCH")).verdict).toBe("UNSURE");
});
it("the notes outlive the reading they belong to", async () => {
  vi.useFakeTimers();
  await noteFlip(id, { try: "a", at: Date.now(), end: "red", red: as("MISMATCH") });
  vi.advanceTimersByTime(601_000);
  expect((await tryOnce("MATCH")).verdict).toBe("MISMATCH");
});
it("the answer is weighed before anything is said about it", async () => {
  const said: string[] = [];
  const checked = await finishPhotoCheck(as("MISMATCH"), null, () => {}, { explain: async (result) => { said.push(result.verdict); return { summary: "", pharmacyScript: "" }; } }, async (result) => ({ ...result, verdict: "UNSURE" }));
  expect(checked.result.verdict).toBe("UNSURE"); expect(said).toEqual(["UNSURE"]);
});
