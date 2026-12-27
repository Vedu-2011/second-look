// Two servers, one database: what a photo came to must survive a slow "being read" note that arrives after it.
import { expect, it, vi } from "vitest";

const saved = new Map<string, Record<string, unknown>>();
let slow: Promise<void> | null = null;
const redis = {
  hset: async (name: string, more: Record<string, unknown>) => { const wait = slow; slow = null; if (wait) await wait; saved.set(name, { ...saved.get(name), ...structuredClone(more) }); return 1; },
  expire: async () => 1, hgetall: async (name: string) => structuredClone(saved.get(name) ?? null),
};
vi.mock("./redis", () => ({ getRedis: () => redis, key: (v: string) => "sl:" + v }));
const server = async () => { vi.resetModules(); return import("./result-store"); };
const RED = { red: true, question: false, held: true as const, pills: 1 };

it("a 'being read' note that arrives late never replaces what the photo came to", async () => {
  const one = await server(), two = await server(), note = { id: "p1", pile: "a", after: [], photos: "P" };
  let arrives = () => {}; slow = new Promise((go) => { arrives = go; });
  const late = one.noteBottlePhoto("a", { ...note, open: null, running: true, at: Date.now() });
  await one.noteBottlePhoto("a", { ...note, open: RED });
  arrives(); await late;
  for (const seen of [await one.bottleNotes("a"), await two.bottleNotes("a")]) expect(seen).toMatchObject({ complete: true, notes: [{ id: "p1", open: RED }] });
  expect((await two.bottleNotes("a")).notes).toHaveLength(1); // the "being read" one no longer counts
});
it("a photo whose end nobody noted stays 'being read', beside the others", async () => {
  const one = await server(), two = await server();
  await one.noteBottlePhoto("b", { id: "p1", pile: "b", after: [], open: null, photos: "P", running: true, at: 1 });
  const { notes } = await two.noteBottlePhoto("b", { id: "p2", pile: "b", after: [], open: null, photos: "P" });
  expect(notes.map((n) => [n.id, Boolean(n.running)]).sort()).toEqual([["p1", true], ["p2", false]]);
});
