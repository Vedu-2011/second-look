// Shared by the two paid scripts: the key, the spend log with a hard cap, and small file helpers.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { CacheTokens } from "../../src/lib/ai/client";
import type { Product } from "../../src/lib/fda/types";

export const MODEL = "claude-sonnet-5-5", IN_USD_PER_M = 2, OUT_USD_PER_M = 10;
/** Cached tokens are billed apart from input tokens, as a share of the input price. */
const CACHE_WRITE = 1.25, CACHE_READ = 0.05, NO_CACHE: CacheTokens = { write: 0, read: 0 };
/** Set aside before each request: more input than any request here has, plus every output token it may use. */
export const INPUT_BOUND = 9_000;
export const usdOf = (input: number, output: number, cache: CacheTokens = NO_CACHE): number =>
  ((input + cache.write * CACHE_WRITE + cache.read * CACHE_READ) * IN_USD_PER_M + output * OUT_USD_PER_M) / 1e6;

export type KeyPill = { role: "right" | "wrong"; ndc: string; side: number; turn: number; box: [number, number, number, number] };
export type KeyPour = { id: string; kind: "alike" | "different" | "none"; labelNdc: string; labelName: string; sha256: string; bytes: number; pills: KeyPill[] };
export type Key = { seed: number; width: number; height: number; pxPerMm: number; pours: KeyPour[] };
export type PickedProduct = { ndc: string; title: string; imprint: string; colorCodes: Product["colorCodes"]; shape: string | null; sizeMm: number };

/** Which pours to use: "70" is the first 70, "71-100" is p071 to p100. */
export function pickPours(pours: readonly KeyPour[], which: string): KeyPour[] {
  const [from, to] = which.includes("-") ? which.split("-").map(Number) : [1, Number(which)];
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from) throw new Error(`"${which}" is not a count or a range of pours`);
  return pours.slice(from - 1, to);
}

export const readJson = <T,>(file: string): T => JSON.parse(readFileSync(file, "utf8")) as T;
export function saveJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, `${JSON.stringify(value, null, 1)}\n`);
  renameSync(`${file}.tmp`, file);
}

/** Read at run time only. Never printed, never written anywhere. KV_ settings are dropped so nothing can reach Redis. */
export function prepareEnv(): void {
  for (const name of ["KV_REST_API_URL", "KV_REST_API_TOKEN", "VISION_MODEL", "TEXT_MODEL", "VERCEL_ENV"]) delete process.env[name];
  process.env.ANTHROPIC_API_KEY = readFileSync(path.join(homedir(), ".config/anthropic/api-key"), "utf8").trim();
}

export class CapError extends Error {}
type Line = { id: number; pour: string; reserved?: number; input?: number; output?: number; usd?: number };
/** One process per file. A request that never reported its usage keeps its full reservation, so the total can only be too high. */
export class SpendLog {
  private readonly open = new Map<number, number>();
  private total = 0;
  private next = 0;
  constructor(private readonly file: string, private readonly capUsd: number) {
    mkdirSync(path.dirname(file), { recursive: true });
    if (!existsSync(file)) return;
    for (const text of readFileSync(file, "utf8").split("\n").filter(Boolean)) {
      const line = JSON.parse(text) as Line;
      this.next = Math.max(this.next, line.id + 1);
      if (line.reserved !== undefined) this.open.set(line.id, line.reserved);
      else { this.open.delete(line.id); this.total += line.usd ?? 0; }
    }
  }
  committed(): number { return this.total + [...this.open.values()].reduce((a, b) => a + b, 0); }
  reserve(pour: string, maxOutput: number): number {
    const reserved = usdOf(INPUT_BOUND, maxOutput), id = this.next++;
    if (this.committed() + reserved > this.capUsd) throw new CapError(`Stopped before a paid call: this log's cap is $${this.capUsd}.`);
    this.open.set(id, reserved);
    appendFileSync(this.file, `${JSON.stringify({ id, pour, reserved })}\n`);
    return id;
  }
  settle(id: number, pour: string, input: number, output: number, cache?: CacheTokens): void {
    const usd = usdOf(input, output, cache);
    this.open.delete(id);
    this.total += usd;
    appendFileSync(this.file, `${JSON.stringify({ id, pour, input, output, ...(cache ? { cacheWrite: cache.write, cacheRead: cache.read } : {}), usd })}\n`);
  }
}
/** A dropped connection, account or rate-limit trouble is ours, not an answer: the pour is not saved, and a rerun picks it up. */
export const isAccountTrouble = (error: unknown): boolean =>
  error instanceof CapError || /\b(401|403|429|529)\b|credit balance|rate.?limit|overloaded|authentication|connection error/i.test(error instanceof Error ? error.message : String(error));
