// Tuning on known pours: is a print read better from a bigger close-up, or from one shown four ways up?
// Every way is asked fresh, the plain one too, so all start equal. Graded by the print of the pill that is really there.
// Usage: tsx 12-crop-try.mts <key.json> <products.json> <pour dir> <tune dir> <out.json> <cap usd> <pills>
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { cleanPillReading } from "../../src/lib/ai/clean-pill";
import { toolRead } from "../../src/lib/ai/client";
import { readPillPrompt, readPillTool } from "../../src/lib/ai/prompts/read-pill";
import { pillReadingSchema, toPillReading } from "../../src/lib/ai/schemas";
import { standing } from "../../src/lib/bottle/two-readings";
import { fourWays, largeCrop } from "./crop-ways";
import { MODEL, prepareEnv, readJson, saveJson, SpendLog, type Key, type KeyPill, type PickedProduct } from "./common";

const [keyFile, productsFile, pourDir, tuneDir, out, cap, wanted] = process.argv.slice(2);
const KNOWN = 70, AT_ONCE = 6, MAX_OUTPUT = 1200, CROP_MARGIN = 0.1;
type Mark = { box: { x: number; y: number; width: number; height: number }; print: string[]; printConfidence: number };
type Pick = { id: string; pill: KeyPill; imprint: string; was: string[] };
type Answer = { id: string; ndc: string; role: string; imprint: string; way: string; print: string[]; confidence: number; standing: string };
const FOUR_WAYS_NOTE = "\nThis image is a sheet that shows ONE pill four times, each copy a quarter turn further. Work out which copy is the right way up and read that one. Report one pill, once, with multiplePills false.";
const key = readJson<Key>(keyFile);
const products = new Map(readJson<{ pours: { label: PickedProduct; wrong?: PickedProduct | null }[] }>(productsFile).pours.slice(0, KNOWN).flatMap((p) => [p.label, p.wrong]).flatMap((p) => (p ? [[p.ndc, p.imprint] as const] : [])));

/** Pills whose print was seen but not surely read, in an order fixed by their place in the key. */
const picks: Pick[] = key.pours.slice(0, KNOWN).flatMap((pour) => {
  const file = path.join(tuneDir, "app", `${pour.id}.json`), marks = existsSync(file) ? readJson<{ pills?: Mark[] }>(file).pills ?? [] : [];
  return pour.pills.flatMap((pill): Pick[] => {
    const [x, y, w, h] = pill.box, imprint = products.get(pill.ndc);
    const mark = marks.find(({ box: b }) => { const cx = (b.x + b.width / 2) * key.width, cy = (b.y + b.height / 2) * key.height; return cx >= x && cx <= x + w && cy >= y && cy <= y + h; });
    return imprint && mark && mark.print.length && mark.printConfidence < 0.7 ? [{ id: pour.id, pill, imprint, was: mark.print }] : [];
  });
});
const step = Math.max(1, picks.length / Number(wanted)), chosen = Array.from({ length: Math.min(picks.length, Number(wanted)) }, (_, i) => picks[Math.floor(i * step)]);
console.log(picks.length, "pills with an unsure print,", chosen.length, "tried");
prepareEnv();
const log = new SpendLog(out.replace(/\.json$/, "-spend.jsonl"), Number(cap));
const ways: Record<string, (crop: Buffer) => Promise<Buffer>> = { plain: async (c) => c, large: largeCrop, fourWays };

async function ask({ id, pill, imprint }: Pick, way: string): Promise<Answer | null> {
  const [x, y, w, h] = pill.box, margin = Math.round(Math.max(w, h) * CROP_MARGIN), left = Math.max(0, x - margin), top = Math.max(0, y - margin);
  const crop = await sharp(readFileSync(path.join(pourDir, `${id}.jpg`))).extract({ left, top, width: Math.min(key.width - left, w + 2 * margin), height: Math.min(key.height - top, h + 2 * margin) }).png().toBuffer();
  let call = -1;
  try {
    const reading = toPillReading(await toolRead({ image: { mediaType: "image/png", base64: (await ways[way](crop)).toString("base64") }, model: MODEL, maxRetries: 0,
      system: readPillPrompt + (way === "fourWays" ? FOUR_WAYS_NOTE : ""), tool: readPillTool, validate: (input) => pillReadingSchema.parse(cleanPillReading(input)),
      beforeAttempt: async () => { call = log.reserve(id, MAX_OUTPUT); }, onUsage: (_model, input, output) => log.settle(call, id, input, output) }));
    return { id, ndc: pill.ndc, role: pill.role, imprint, way, print: reading.imprintSides, confidence: reading.imprintConfidence, standing: reading.imprintSides.length ? standing(reading, [imprint]) : "none" };
  } catch (error) { console.error(id, way, error instanceof Error ? error.message.slice(0, 120) : "failed"); return null; }
}
const jobs = chosen.flatMap((pick) => Object.keys(ways).map((way) => ({ pick, way }))), answers: Answer[] = [];
let next = 0;
await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (next < jobs.length) { const { pick, way } = jobs[next++], answer = await ask(pick, way); if (answer) answers.push(answer); } }));
saveJson(out, answers.sort((a, b) => a.id.localeCompare(b.id) || a.ndc.localeCompare(b.ndc) || a.way.localeCompare(b.way)));
const right = (a: Answer): boolean => a.standing === "whole" || a.standing === "side";
for (const way of Object.keys(ways)) {
  const of = answers.filter((a) => a.way === way), sure = of.filter((a) => a.confidence >= 0.7);
  console.log(way.padEnd(9), "answers", of.length, "| right print", of.filter(right).length, "| wrong print", of.filter((a) => a.print.length && !right(a)).length, "| none", of.filter((a) => !a.print.length).length, "| sure and right", sure.filter(right).length, "| sure and wrong", sure.filter((a) => a.print.length && !right(a)).length);
}
console.log("committed $" + log.committed().toFixed(3));
