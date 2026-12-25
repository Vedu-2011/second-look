// Step 3 of the pour fix: collect one whole-photo look per known pour, so the rules can be tuned for $0 afterwards.
// Usage: tsx 8-photo-looks.mts <key.json> <pour dir> <out dir> <cap usd> <count> [at once]
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { readPhoto } from "../../src/lib/ai/readers";
import { photoImage } from "../../src/lib/bottle/photo-look";
import { MODEL, prepareEnv, readJson, saveJson, SpendLog, type Key } from "./common";

const [keyFile, pourDir, outDir, cap, count, atOnce = "4"] = process.argv.slice(2), MAX_OUTPUT = 4000;
prepareEnv();
const log = new SpendLog(path.join(outDir, "spend-photo.jsonl"), Number(cap)), todo = readJson<Key>(keyFile).pours.slice(0, Number(count));
let next = 0;
await Promise.all(Array.from({ length: Number(atOnce) }, async () => {
  while (next < todo.length) {
    const { id } = todo[next++], out = path.join(outDir, "photo-looks", `${id}.json`);
    if (existsSync(out)) continue;
    const image = await photoImage(readFileSync(path.join(pourDir, `${id}.jpg`))), started = performance.now();
    let call = -1, usage = { input: 0, output: 0 };
    const ask = (): ReturnType<typeof readPhoto> => readPhoto(image, { model: MODEL, maxRetries: 0, beforeAttempt: async () => { call = log.reserve(id, MAX_OUTPUT); },
      onUsage: (_model, input, output) => { log.settle(call, id, input, output); usage = { input, output }; } });
    // A dropped connection gave no answer: leave this pour for the next run instead of stopping the others.
    const answer = await ask().catch((error: unknown) => { console.error(id, error instanceof Error ? error.message.slice(0, 120) : "failed"); return null; });
    if (!answer) continue;
    saveJson(out, { id, seconds: Math.round(performance.now() - started) / 1000, usage, ...answer });
  }
}));
console.log("committed $" + log.committed().toFixed(3));
