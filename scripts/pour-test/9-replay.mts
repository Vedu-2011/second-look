// Tuning on known pours: the pour check run again from saved readings. $0: no key is read and no reader is ever called.
// A reading that isn't saved counts as a dropped one, and is counted in "missing".
// Usage: tsx 9-replay.mts <key.json> <pour dir> <tune dir> <out dir> <part> <parts>
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { deserialize, serialize } from "node:v8";
import type { ImageInput, ReadOptions } from "../../src/lib/ai/client";
import { requestReadCache } from "../../src/lib/ai/read-cache";
import type { AiPhotoReading } from "../../src/lib/ai/schemas";
import { runBottleCheck } from "../../src/lib/bottle/check-bottle";
import { bottleDisplayState } from "../../src/lib/bottle/display";
import { segmentBottle, SegmentationError, type SegmentedBottle } from "../../src/lib/bottle/segment";
import { readJson, saveJson, type Key, type KeyPour } from "./common";

const [keyFile, pourDir, tuneDir, outDir, part, parts] = process.argv.slice(2);
/** The pours the finished test already used. The rest are held back until the freeze, so this script can't reach them. */
const KNOWN = 70;

/** Finding the pills is the slow part and never changes between replays, so it is kept until the photo or segment.ts does. */
const finder = readFileSync("src/lib/bottle/segment.ts");
async function findPills(photo: Buffer): Promise<SegmentedBottle> {
  const file = path.join(path.dirname(outDir), "found", `${createHash("sha256").update(finder).update(photo).digest("hex")}.bin`);
  if (existsSync(file)) {
    const kept = deserialize(readFileSync(file)) as SegmentedBottle;
    return { ...kept, crops: kept.crops.map((c) => Buffer.from(c)), ...(kept.clumpCrops ? { clumpCrops: kept.clumpCrops.map((c) => (c ? Buffer.from(c) : c)) } : {}) };
  }
  const found = await segmentBottle(photo);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, serialize(found));
  return found;
}
async function replay(pour: KeyPour): Promise<void> {
  const readsFile = path.join(tuneDir, "app-reads", `${pour.id}.json`), lookFile = path.join(tuneDir, "photo-looks", `${pour.id}.json`);
  const reads: Record<string, unknown> = existsSync(readsFile) ? readJson(readsFile) : {};
  let missing = 0;
  const store = { get: async (k: string): Promise<unknown> => structuredClone(reads[k] ?? null), set: async (): Promise<void> => {} };
  const notSaved = async (_image: ImageInput, _options: ReadOptions): Promise<never> => { void _image; void _options; missing++; throw new Error("This reading is not saved"); };
  const cache = requestReadCache(pour.id, store);
  const save = (value: object): void => saveJson(path.join(outDir, "app", `${pour.id}.json`), { id: pour.id, sha256: pour.sha256, seconds: 0, resumed: true, usage: [], missing, ...value });
  const photo = readFileSync(path.join(pourDir, `${pour.id}.jpg`));
  let prepared;
  try { prepared = await findPills(photo); }
  catch (error) { if (!(error instanceof SegmentationError)) throw error; save({ retake: error.code }); return; }
  const result = await runBottleCheck({ mediaType: "image/jpeg", base64: "" }, photo, async () => {}, () => {}, {
    prepared, checkAnyway: true, label: { ndc: pour.labelNdc, drugName: pour.labelName },
    readPill: cache("pill", notSaved), readPillGroup: cache("group", notSaved),
    readPhoto: existsSync(lookFile) ? async () => readJson<AiPhotoReading>(lookFile) : notSaved,
  });
  if (!result) { save({ retake: "no result" }); return; }
  save({ decision: result.decision.verdict, pills: result.pills.map((p) => ({ number: p.number, box: p.box, state: bottleDisplayState(p), verdict: p.result.verdict,
    print: p.result.pill.imprintSides, printConfidence: p.result.pill.imprintConfidence, colors: p.result.pill.colors, shape: p.result.pill.shape,
    reasons: p.result.reasons, odd: p.odd ?? null, warning: p.appearanceWarning ?? null, doubleRead: p.doubleRead ?? null })) });
}
const pours = readJson<Key>(keyFile).pours.slice(0, KNOWN).filter((_, i) => i % Number(parts) === Number(part));
for (const pour of pours) await replay(pour);
