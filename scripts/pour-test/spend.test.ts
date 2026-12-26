import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { CapError, SpendLog, usdOf } from "./common";

const fresh = (): string => path.join(mkdtempSync(path.join(tmpdir(), "spend-")), "log.jsonl");

test("cache tokens are billed: a write at 1.25 times and a read at 0.05 times the input price", () => {
  expect(usdOf(1_000_000, 0)).toBeCloseTo(2);
  expect(usdOf(0, 1_000_000)).toBeCloseTo(10);
  expect(usdOf(0, 0, { write: 1_000_000, read: 0 })).toBeCloseTo(2.5);
  expect(usdOf(0, 0, { write: 0, read: 1_000_000 })).toBeCloseTo(0.1);
});
test("the spend log adds cache tokens, and still has them after a restart", () => {
  const file = fresh(), log = new SpendLog(file, 1);
  log.settle(log.reserve("p101", 1200), "p101", 1_000, 100, { write: 2_000, read: 4_000 });
  const usd = 0.002 + 0.001 + 0.005 + 0.0004;
  expect(log.committed()).toBeCloseTo(usd, 10);
  expect(new SpendLog(file, 1).committed()).toBeCloseTo(usd, 10);
  expect(JSON.parse(readFileSync(file, "utf8").trim().split("\n")[1])).toMatchObject({ input: 1_000, output: 100, cacheWrite: 2_000, cacheRead: 4_000 });
});
test("cache tokens alone can use up the cap", () => {
  const log = new SpendLog(fresh(), 0.05);
  log.settle(log.reserve("p101", 1200), "p101", 0, 0, { write: 10_000, read: 0 });
  expect(() => log.reserve("p101", 1200)).toThrow(CapError);
});
test("a line without cache tokens is written as it always was", () => {
  const file = fresh(), log = new SpendLog(file, 1);
  log.settle(log.reserve("p101", 1200), "p101", 1_000, 100);
  expect(readFileSync(file, "utf8").trim().split("\n")[1]).toBe('{"id":0,"pour":"p101","input":1000,"output":100,"usd":0.003}');
});
