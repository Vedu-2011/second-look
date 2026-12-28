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
const { startTry, onePillLeft, FROM_BEFORE } = await import("./flip-tries");
const { noteFlip } = await import("./flip-store");
const { finishPhotoCheck } = await import("./photo-check");

const as = (verdict: CheckResult["verdict"]): CheckResult => ({ ...SAMPLE_RESULTS[0].result, verdict });
let id = "";
beforeEach(() => { id = crypto.randomUUID(); redis.on = false; redis.down = false; redis.store = {}; });
afterEach(() => { vi.useRealTimers(); });
const tryOnce = async (verdict: CheckResult["verdict"], withPhoto = true) => (await startTry(id, withPhoto ? "other" : null).then((t) => t.settle(as(verdict))));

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
  const [a, b] = await Promise.all([startTry(id, "other"), startTry(id, "other")]);
  expect((await a.settle(as("MATCH"))).verdict).toBe("UNSURE");
  expect((await b.settle(as("MISMATCH"))).verdict).toBe("MISMATCH");
});
it("a photo that got lost: skipping it is no way out, a new photo is", async () => {
  await (await startTry(id, "other")).lost();
  expect((await tryOnce("MATCH", false)).verdict).toBe("UNSURE");
  id = crypto.randomUUID();
  await (await startTry(id, "other")).lost();
  expect((await tryOnce("MATCH")).verdict).toBe("MATCH");
});
it("a try that never ended counts as lost after a while", async () => {
  vi.useFakeTimers();
  await startTry(id, "other");
  vi.advanceTimersByTime(80_000);
  expect((await tryOnce("MATCH", false)).verdict).toBe("UNSURE");
});
it("an answer that was already given is not lost when something later fails", async () => {
  const first = await startTry(id, "other"); await first.settle(as("MATCH")); await first.lost();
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
  const checked = await finishPhotoCheck(as("MISMATCH"), null, () => {}, { explain: async (result) => { said.push(result.verdict); return { summary: "", pharmacyScript: "" }; } }, { reads: async () => {}, settle: async (result) => ({ ...result, verdict: "UNSURE" }) });
  expect(checked.result.verdict).toBe("UNSURE"); expect(said).toEqual(["UNSURE"]);
});

it("a red from another try says that it is from before", async () => {
  await tryOnce("MISMATCH");
  expect((await tryOnce("MATCH")).reasons[0]).toBe(FROM_BEFORE);
});
it("waiting for another try leaves nothing behind once that one has ended fine", async () => {
  const [a, b] = await Promise.all([startTry(id, "first"), startTry(id, "first")]);
  expect((await a.settle(as("MATCH"))).verdict).toBe("UNSURE"); expect(a.waits()).toBe(true);
  expect((await b.settle(as("MATCH"))).verdict).toBe("MATCH"); expect(b.waits()).toBe(false);
  expect((await tryOnce("MATCH")).verdict).toBe("MATCH");
});
it("a question for the person is no answer, but a red before it is told instead", async () => {
  expect(await (await startTry(id, "first")).asks()).toBeNull();
  expect((await tryOnce("MATCH", false)).verdict).toBe("MATCH");
  await tryOnce("MISMATCH");
  expect(await (await startTry(id, "first")).asks()).toMatchObject({ verdict: "MISMATCH" });
});
it("a first side that got lost is made up for by the next one, so the other side can still be skipped", async () => {
  await (await startTry(id, "first")).lost(); await (await startTry(id, "first")).asks();
  expect((await tryOnce("MATCH", false)).verdict).toBe("MATCH");
});
it("what a pour hears of a single pill without an answer", async () => {
  expect(await onePillLeft(id)).toEqual({ red: false, running: false, complete: true, looks: [], never: [] });
  const first = await startTry(id, "first"); expect(await onePillLeft(id)).toMatchObject({ red: false, running: true });
  await first.settle(as("MISMATCH")); expect(await onePillLeft(id)).toMatchObject({ red: true, running: false });
  redis.on = true; redis.down = true;
  const store = redis.store; redis.store = new Proxy(store, { get: () => { throw new Error("down"); } });
  expect(await onePillLeft(id)).toMatchObject({ complete: false }); redis.store = {};
});

it("a check that was cut off before anyone knew what it saw is a doubt, for the next try and for a pour", async () => {
  vi.useFakeTimers(); await startTry(id, "first"); vi.advanceTimersByTime(80_000);
  expect(await onePillLeft(id)).toMatchObject({ running: false, complete: false });
  const next = await startTry(id, "first"); expect((await next.settle(as("MATCH"))).verdict).toBe("UNSURE"); expect(next.waits()).toBe(false);
});
it("a photo that couldn't be judged now is judged by the try after", async () => {
  const pill = SAMPLE_RESULTS[0].result.pill, first = await startTry(id, "first"); await first.reads(pill); await first.lost();
  const second = await startTry(id, "first");
  expect((await second.settle(as("MATCH"), async () => { throw new Error("FDA down"); })).verdict).toBe("UNSURE"); expect(second.waits()).toBe(true);
  expect((await (await startTry(id, "first")).settle(as("MATCH"), async () => ({ red: as("MISMATCH") }))).verdict).toBe("MISMATCH");
  expect((await tryOnce("MATCH")).verdict).toBe("MISMATCH");
});
it("a try the page sent that nobody has a note of is a doubt that stays, and a red still wins", async () => {
  const lost = crypto.randomUUID(), mine = crypto.randomUUID(), page = { sent: mine, tried: [lost, mine] };
  const now = await startTry(id, "first", page), result = await now.settle(as("MATCH"));
  expect(result).toMatchObject({ verdict: "UNSURE", matchedProduct: null }); expect(result.reasons[0]).toContain("never ended"); expect(now.never?.()).toEqual([lost]);
  expect((await tryOnce("MATCH")).verdict).toBe("UNSURE"); // it has a note now
  expect(await onePillLeft(id)).toMatchObject({ complete: false }); expect((await onePillLeft(crypto.randomUUID(), [lost])).never).toEqual([lost]);
  expect((await (await startTry(id, "first", { tried: [crypto.randomUUID()] })).settle(as("MISMATCH"))).verdict).toBe("MISMATCH");
});
