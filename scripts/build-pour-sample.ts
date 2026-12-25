// Saves ONE real whole-bottle check as the "pour" sample: nine metformin tablets and one amoxicillin, our own photo,
// with a made-up label. The site shows this saved file, so opening the sample costs nothing.
// Paid once (hold PAID-API LOCK, cap $0.50). Finished readings are kept in the ledger, so a rerun is free (and saves nothing, so the date stays true).
// Usage: node --env-file-if-exists=.env.local --import tsx scripts/build-pour-sample.ts [--live]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { runBottleCheck } from "@/lib/bottle/check-bottle";
import { phase10bReaders } from "./lib/phase10b-readers";

const real = "test-images/real/bottle", generated = "test-images/bottle/generated", photos = "public/samples/pour";

async function main() {
  await mkdir(generated, { recursive: true });
  const readers = phase10bReaders({ live: process.argv.includes("--live"), file: `${generated}/pour-sample-usage.json`, budgetUsd: 0.5, scope: "pour-sample" });
  const paidBefore = JSON.stringify(readers.summary());
  const failures: string[] = [];
  const note = <A extends unknown[], R>(read: (...a: A) => Promise<R>) => async (...a: A) => {
    try { return await read(...a); } catch (error) { failures.push(error instanceof Error ? error.message.slice(0, 160) : "read failed"); throw error; }
  };
  // rotate() applies the camera's orientation; sharp drops EXIF (place, phone) from everything it writes.
  const labelBytes = await sharp(await readFile(`${real}/label.jpg`)).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  const pills = await readFile(`${real}/pills.jpg`);
  const result = await runBottleCheck({ mediaType: "image/jpeg", base64: labelBytes.toString("base64") }, pills, async () => {}, () => {},
    { readLabel: note(readers.readLabel), readPill: note(readers.readPill), readPillGroup: note(readers.readPillGroup) });
  readers.report();
  if (!result) throw new Error("The photo was sent back for a retake, so nothing was saved.");
  await writeFile(`${generated}/pour-sample-raw.json`, JSON.stringify(result, null, 1) + "\n");
  console.log(JSON.stringify({ decision: result.decision, failures, pills: result.pills.map((p) => [p.number, p.result.verdict, p.result.pill.imprintSides.join("/"), p.result.pill.imprintConfidence]) }, null, 1));
  const wrong = result.pills.filter((p) => p.result.verdict === "MISMATCH");
  // Never save a run that failed part-way or that didn't show what the sample says it shows. Nothing is edited by hand.
  // The pages say "nine match" and "pill 5", so that is exactly what has to be true.
  const matched = result.pills.filter((p) => p.result.verdict === "MATCH").length;
  if (failures.length || result.decision.verdict !== "MISMATCH" || result.pills.length !== 10 || matched !== 9 || wrong.length !== 1 || wrong[0].number !== 5 || !wrong[0].result.pill.imprintSides.includes("93"))
    throw new Error("This run doesn't end in Doesn't match on the one wrong pill, so it wasn't saved as the sample.");
  if (JSON.stringify(readers.summary()) === paidBefore) return console.log("Same readings as the saved sample, so the file and its date stay as they are.");
  await mkdir(photos, { recursive: true });
  await sharp(labelBytes).toFile(`${photos}/label.jpg`);
  await sharp(pills).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toFile(`${photos}/pills.jpg`);
  await writeFile("src/lib/sample-results/pour.json", JSON.stringify(result) + "\n");
  console.log("Saved.");
}
main().catch((error) => { console.error(error instanceof Error ? error.message : "Run failed"); process.exitCode = 1; });
