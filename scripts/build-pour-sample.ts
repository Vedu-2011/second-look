// Saves ONE real whole-bottle check as the "pour" sample: nine metformin tablets and one amoxicillin, our own photo,
// with a made-up label. The site shows this saved file, so opening the sample costs nothing.
// Paid once (hold PAID-API LOCK, cap $0.50). Finished readings are kept in the ledger, so a rerun is free.
// Usage: node --env-file-if-exists=.env.local --import tsx scripts/build-pour-sample.ts [--live]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { runBottleCheck } from "@/lib/bottle/check-bottle";
import { phase10bReaders } from "./lib/phase10b-readers";

const real = "test-images/real/bottle", generated = "test-images/bottle/generated", photos = "public/samples/pour";

async function main() {
  await mkdir(generated, { recursive: true });
  const readers = phase10bReaders({ live: process.argv.includes("--live"), file: `${generated}/pour-sample-usage.json`, budgetUsd: 0.5, scope: "pour-sample" });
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
  if (failures.length || result.decision.verdict !== "MISMATCH" || wrong.length !== 1 || !wrong[0].result.pill.imprintSides.includes("93"))
    throw new Error("This run doesn't end in Doesn't match on the one wrong pill, so it wasn't saved as the sample.");
  await mkdir(photos, { recursive: true });
  await sharp(labelBytes).toFile(`${photos}/label.jpg`);
  await sharp(pills).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toFile(`${photos}/pills.jpg`);
  await writeFile("src/lib/sample-results/pour.json", JSON.stringify(result) + "\n");
  console.log("Saved.");
}
main().catch((error) => { console.error(error instanceof Error ? error.message : "Run failed"); process.exitCode = 1; });
