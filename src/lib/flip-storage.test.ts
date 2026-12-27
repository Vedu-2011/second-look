// Two servers, one database that goes away for a moment: a try nobody could note yet must still be known about while it reads.
import { expect, it, vi } from "vitest";
import { SAMPLE_RESULTS } from "./sample-results";

const saved = new Map<string, Record<string, unknown>>();
let down = 0;
const redis = {
  hset: async (name: string, more: Record<string, unknown>) => { if (down-- > 0) throw new Error("down"); saved.set(name, { ...saved.get(name), ...structuredClone(more) }); },
  expire: async () => 1, hgetall: async (name: string) => structuredClone(saved.get(name) ?? null),
};
vi.mock("./redis", () => ({ getRedis: () => redis, key: (v: string) => "sl:" + v }));
const server = async () => { vi.resetModules(); return import("./flip-tries"); };
const fine = SAMPLE_RESULTS[0].result, wrong = { ...fine.pill, imprintSides: ["TEVA", "5728"], imprintConfidence: 0.95 };

it("a try whose first note got lost is told a moment later, so another try isn't fine before it ends", async () => {
  const one = await server(), two = await server(); down = 2;
  const slow = await one.startTry("a", "first"), quick = await two.startTry("a", "first");
  expect((await quick.settle(fine)).verdict).not.toBe(fine.verdict); expect(quick.waits()).toBe(true);
  await slow.reads(wrong); await slow.lost();
  expect((await (await two.startTry("a", "first")).settle(fine)).verdict).not.toBe(fine.verdict);
}, 20_000);
it("what a try read, and how it ended, is noted once the database is back", async () => {
  const one = await server(), two = await server(), first = await one.startTry("b", "first");
  down = 2; await first.reads(wrong); down = 2; await first.lost();
  const next = await two.startTry("b", "first"); expect((await next.settle(fine)).verdict).not.toBe(fine.verdict); expect(next.waits()).toBe(false);
}, 20_000);
it("a database that stays away holds a check up for a few seconds only", async () => {
  const { startTry } = await server(), from = Date.now(); down = 1000;
  const only = await startTry("c", "first"); expect(Date.now() - from).toBeLessThan(6000);
  expect((await only.settle(fine)).verdict).not.toBe(fine.verdict); expect(only.waits()).toBe(true); down = 0;
}, 20_000);
