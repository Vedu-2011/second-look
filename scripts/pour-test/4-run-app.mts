// Step 4: the live app's own path on each pour. Find the pills, read each one, check it against FDA records.
// The same calls as src/app/api/check-bottle/route.ts, with an in-memory/file store in place of Redis. src/ is not changed.
// Usage: tsx 4-run-app.mts <key.json> <pour dir> <out dir> <cap usd> <count or range, like 71-100> [part] [parts] [cache]
// "cache" as the last word keeps the instructions in Anthropic's five-minute cache. Same words, model and settings; the live app does not.
// A whole-photo look saved in <out dir>/photo-looks is used instead of paying for that pour's look again.
// Every AI answer is kept word for word in <out dir>/raw-answers; the ones that failed or were asked again say "failed".
// Resumable: finished pours are skipped, and readings already paid for in an unfinished pour are reused.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { CacheTokens, ImageInput, ReadOptions } from "../../src/lib/ai/client";
import { requestReadCache } from "../../src/lib/ai/read-cache";
import { FLAG_MAX_TOKENS } from "../../src/lib/ai/prompts/flag-pills";
import type { AiPhotoReading } from "../../src/lib/ai/schemas";
import { readFlags, readPhoto, readPill, readPillGroup } from "../../src/lib/ai/readers";
import { runBottleCheck } from "../../src/lib/bottle/check-bottle";
import { captureCoaching } from "../../src/lib/bottle/coaching";
import { bottleDisplayState } from "../../src/lib/bottle/display";
import { segmentBottle, SegmentationError } from "../../src/lib/bottle/segment";
import type { BottleEvent } from "../../src/lib/bottle/types";
import { listenToAnswers } from "./raw-answers";
import { isAccountTrouble, pickPours, prepareEnv, readJson, saveJson, SpendLog, type Key, type KeyPour } from "./common";

const [keyFile, pourDir, outDir, cap, count, part = "0", parts = "1", caching] = process.argv.slice(2);
const READ_DEADLINE_MS = 262_000; // the live route's
prepareEnv();
const log = new SpendLog(path.join(outDir, `spend-app-${part}.jsonl`), Number(cap));
const raw = listenToAnswers();
type Reader<T> = (image: ImageInput, options: ReadOptions) => Promise<T>;

async function check(pour: KeyPour): Promise<void> {
  const out = path.join(outDir, "app", `${pour.id}.json`), readsFile = path.join(outDir, "app-reads", `${pour.id}.json`), lookFile = path.join(outDir, "photo-looks", `${pour.id}.json`), rawFile = path.join(outDir, "raw-answers", `${pour.id}.jsonl`);
  if (existsSync(out)) return;
  const photo = readFileSync(path.join(pourDir, `${pour.id}.jpg`));
  if (createHash("sha256").update(photo).digest("hex") !== pour.sha256) throw new Error(`${pour.id}: the photo is not the one in the key`);
  const reads: Record<string, unknown> = existsSync(readsFile) ? readJson(readsFile) : {}, resumed = Object.keys(reads).length > 0;
  const store = {
    get: async (k: string): Promise<unknown> => structuredClone(reads[k] ?? null),
    set: async (k: string, value: unknown): Promise<void> => { reads[k] = value; saveJson(readsFile, reads); },
  };
  let trouble: unknown;
  const failures: string[] = [], usage: ({ input: number; output: number } & Partial<CacheTokens>)[] = [], events: BottleEvent[] = [];
  const started = performance.now(), deadline = Date.now() + READ_DEADLINE_MS;
  /** Same reader, same options. Only the spend log, the route's deadline and, if asked, the cache mark are added. */
  const metered = <T,>(reader: Reader<T>, maxOutput: number, call: string): Reader<T> => async (image, options) => {
    let id = -1;
    try {
      return await raw.during(rawFile, call, () => reader(image, { ...options, cacheSystem: caching === "cache", deadline: Math.min(options.deadline ?? deadline, deadline),
        beforeAttempt: async () => { if (trouble) throw trouble; await options.beforeAttempt?.(); id = log.reserve(pour.id, maxOutput); },
        onUsage: (model, input, output, cached) => { log.settle(id, pour.id, input, output, cached); usage.push({ input, output, ...cached }); options.onUsage?.(model, input, output); } }));
    } catch (error) { if (isAccountTrouble(error)) trouble = error; failures.push(error instanceof Error ? error.message.slice(0, 300) : "unknown"); throw error; }
  };
  const cache = requestReadCache(pour.id, store);
  const save = (value: object): void => saveJson(out, { id: pour.id, sha256: pour.sha256, seconds: Math.round(performance.now() - started) / 1000, resumed, usage, failures, ...value });
  let prepared;
  try { prepared = await segmentBottle(photo); }
  catch (error) { if (!(error instanceof SegmentationError)) throw error; save({ retake: error.code }); return; }
  const tips = captureCoaching(prepared);
  const result = await runBottleCheck({ mediaType: "image/jpeg", base64: "" }, photo, async () => {}, (e) => events.push(e), {
    prepared, checkAnyway: true, label: { ndc: pour.labelNdc, drugName: pour.labelName },
    readPill: cache("pill", metered(readPill, 1200, "pill")), readPillGroup: cache("group", metered(readPillGroup, 4000, "group")),
    readPhoto: existsSync(lookFile) ? async () => readJson<AiPhotoReading>(lookFile) : cache("photo", metered(readPhoto, 4000, "photo")),
    readFlags: (image, options, about) => cache(`flags:${JSON.stringify(about)}`, metered((i, o) => readFlags(i, o, about), FLAG_MAX_TOKENS, "flags"))(image, options),
  });
  if (trouble) throw trouble;
  if (!result) { save({ retake: events.find((e) => e.type === "retake")?.code ?? "no result" }); return; }
  save({
    tips, decision: result.decision.verdict, clumps: result.clumps ?? [],
    pills: result.pills.map((p) => ({ number: p.number, box: p.box, state: bottleDisplayState(p), verdict: p.result.verdict, print: p.result.pill.imprintSides, printConfidence: p.result.pill.imprintConfidence,
      colors: p.result.pill.colors, shape: p.result.pill.shape, expected: p.result.expected?.imprintRaw ?? null, matched: p.result.matchedProduct?.title ?? null, saidToBe: p.result.identifiedAs?.title ?? null,
      reasons: p.result.reasons, odd: p.odd ?? null, aiFlag: p.aiFlag ?? false, warning: p.appearanceWarning ?? null, fromRegion: p.fromRegion ?? false, fromPile: p.fromPile ?? false, doubleRead: p.doubleRead ?? null })),
  });
}
const pours = pickPours(readJson<Key>(keyFile).pours, count).filter((_, i) => i % Number(parts) === Number(part));
for (const pour of pours) {
  await check(pour);
  console.log(new Date().toLocaleTimeString("en-US"), pour.id, "saved, committed $" + log.committed().toFixed(3));
}
