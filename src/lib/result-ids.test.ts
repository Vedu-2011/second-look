import { beforeEach, expect, it, vi } from "vitest";
const { get, set } = vi.hoisted(() => ({ get: vi.fn(async (): Promise<unknown> => null), set: vi.fn(async () => "OK") }));
vi.mock("@/lib/redis", () => ({ key: (s: string) => `sl:${s}`, getRedis: () => ({ get, set }) }));
const { clearResultMemoryForTests, getBottleResult, getLabelSession, getResult, saveResult } = await import("./result-store");
beforeEach(() => { get.mockClear(); clearResultMemoryForTests(); });

it("asks the database only for ids this server could have made", async () => {
  for (const id of ["../label", "daily:2026-12-25", "*", "a".repeat(9999), "", "------------------------------------"]) for (const read of [getResult, getBottleResult, getLabelSession]) expect(await read(id)).toBeNull();
  expect(get).not.toHaveBeenCalled();
  await getResult(crypto.randomUUID());
  expect(get).toHaveBeenCalledTimes(1);
});
it("one server keeps at most 200 of its own copies; the database has the rest", async () => {
  const value = { result: {} as never, explanation: {} as never }, first = await saveResult(value);
  await getResult(first); expect(get).not.toHaveBeenCalled();
  for (let i = 0; i < 200; i++) await saveResult(value);
  await getResult(first); expect(get).toHaveBeenCalledTimes(1);
});
