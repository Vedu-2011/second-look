// Step 5: plain AI on the same pours. Same model as the app, the whole photo and the label name, one try each.
// Usage: tsx 5-run-plain.mts <key.json> <pour dir> <out dir> <cap usd> <count or range, like 71-100> [at once]
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { getAnthropic } from "../../src/lib/ai/client";
import { isAccountTrouble, MODEL, pickPours, prepareEnv, readJson, saveJson, SpendLog, type Key, type KeyPour } from "./common";
import { listenToAnswers } from "./raw-answers";
import { PLAIN_MAX_TOKENS, plainAnswerSchema, plainPrompt, plainTool } from "./plain-prompt";

const [keyFile, pourDir, outDir, cap, count, atOnce = "3"] = process.argv.slice(2);
prepareEnv();
const log = new SpendLog(path.join(outDir, "spend-plain.jsonl"), Number(cap)), client = getAnthropic(0), raw = listenToAnswers();

async function ask(pour: KeyPour): Promise<void> {
  const out = path.join(outDir, "plain", `${pour.id}.json`);
  if (existsSync(out)) return;
  const photo = readFileSync(path.join(pourDir, `${pour.id}.jpg`));
  if (createHash("sha256").update(photo).digest("hex") !== pour.sha256) throw new Error(`${pour.id}: the photo is not the one in the key`);
  const id = log.reserve(pour.id, PLAIN_MAX_TOKENS), started = performance.now();
  // Kept word for word in <out dir>/raw-answers-plain, with "failed" when it can't be scored.
  const response = await raw.during(path.join(outDir, "raw-answers-plain", `${pour.id}.jsonl`), "plain", () => client.messages.create({
    model: MODEL, max_tokens: PLAIN_MAX_TOKENS, tools: [plainTool], tool_choice: { type: "auto" },
    messages: [{ role: "user", content: [
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: photo.toString("base64") } },
      { type: "text", text: plainPrompt(pour.labelName, pour.labelNdc) },
    ] }],
  }, { timeout: 120_000 }), (r) => plainAnswerSchema.safeParse(r.content.find((b) => b.type === "tool_use")?.input).success);
  const seconds = Math.round(performance.now() - started) / 1000;
  log.settle(id, pour.id, response.usage.input_tokens, response.usage.output_tokens);
  const tool = response.content.find((b) => b.type === "tool_use"), parsed = plainAnswerSchema.safeParse(tool?.input);
  const text = response.content.flatMap((b) => b.type === "text" ? [b.text] : []).join("\n");
  saveJson(out, { id: pour.id, sha256: pour.sha256, seconds, usage: [{ input: response.usage.input_tokens, output: response.usage.output_tokens }], stop: response.stop_reason, text, answer: parsed.success ? parsed.data : null });
  console.log(new Date().toLocaleTimeString("en-US"), pour.id, "saved, committed $" + log.committed().toFixed(3));
}
const todo = pickPours(readJson<Key>(keyFile).pours, count);
let next = 0, trouble: unknown;
await Promise.all(Array.from({ length: Number(atOnce) }, async () => {
  while (next < todo.length && !trouble) {
    const pour = todo[next++];
    // A dropped connection or account trouble gave no answer, so there is nothing to score: stop, and a rerun asks this pour.
    try { await ask(pour); } catch (error) { trouble = error; console.error(pour.id, isAccountTrouble(error) ? "account trouble" : "no answer", error instanceof Error ? error.message.slice(0, 200) : ""); }
  }
}));
if (trouble) process.exitCode = 1;
