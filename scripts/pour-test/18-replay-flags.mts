// Practice, $0: the real pour check on p001 to p130 from saved readings, with plain AI's saved answers as the flags.
// No key is read and no reader is called. A reading that isn't saved counts as a dropped one ("missing").
// Usage: tsx 18-replay-flags.mts <out dir> <pour-1 | pour-2 | pour-3 | pour-4 | pour-5> [noflags|flags] [part/of]   (one process per set or part, side by side)
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { deserialize, serialize } from "node:v8";
import { mkdirSync, writeFileSync } from "node:fs";
import { requestReadCache } from "../../src/lib/ai/read-cache";
import { flagsSchema, type AiPhotoReading } from "../../src/lib/ai/schemas";
import { runBottleCheck } from "../../src/lib/bottle/check-bottle";
import { bottleDisplayState } from "../../src/lib/bottle/display";
import { segmentBottle, SegmentationError, type SegmentedBottle } from "../../src/lib/bottle/segment";
import { readJson, saveJson, usdOf, type Key, type KeyPour } from "./common";
import { scoreApp, scorePlain, type AppRow, type PlainRow, type Scored } from "./score-lib";

const [outDir, only, mode = "flags", share = "0/1"] = process.argv.slice(2), off = mode === "noflags", [part, of] = share.split("/").map(Number);
const SETS = [
  { name: "pour-1", key: "research/pour/key.json", pours: "research/data/pour/pours", from: "p001", to: "p070", reads: "research/pour-2/tune", plain: "research/pour/answers" },
  { name: "pour-2", key: "research/pour/key.json", pours: "research/data/pour/pours", from: "p071", to: "p100", reads: "research/pour-2/answers", plain: "research/pour-2/answers" },
  { name: "pour-3", key: "research/pour-3/key.json", pours: "research/data/pour-3/pours", from: "p101", to: "p130", reads: "research/pour-3/answers", plain: "research/pour-3/answers" },
  // Added after test 4 was scored, only to count what the flag itself changed there.
  { name: "pour-4", key: "research/pour-4/key.json", pours: "research/data/pour-4/pours", from: "p131", to: "p160", reads: "research/pour-4/answers", plain: "research/pour-4/answers" },
  // Added after test 5 was scored, only to count what later fixes change there. It is not a new score.
  { name: "pour-5", key: "research/pour-5/key.json", pours: "research/data/pour-5/pours", from: "p161", to: "p180", reads: "research/pour-5/answers", plain: "research/pour-5/answers" },
];
const finder = readFileSync("src/lib/bottle/segment.ts"), FOUND = "research/data/pour-3/known12/found";
/** Finding the pills is the slow part, so it is kept until the photo or segment.ts changes. */
async function findPills(photo: Buffer): Promise<SegmentedBottle> {
  const file = path.join(FOUND, `${createHash("sha256").update(finder).update(photo).digest("hex")}.bin`);
  if (existsSync(file)) {
    const kept = deserialize(readFileSync(file)) as SegmentedBottle;
    return { ...kept, crops: kept.crops.map((c) => Buffer.from(c)), ...(kept.clumpCrops ? { clumpCrops: kept.clumpCrops.map((c) => (c ? Buffer.from(c) : c)) } : {}) };
  }
  const found = await segmentBottle(photo);
  mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, serialize(found));
  return found;
}
async function replay(pour: KeyPour, set: (typeof SETS)[number], plain: PlainRow): Promise<AppRow & { missing: number; decision?: string; proof?: unknown; held?: boolean; notes?: unknown[] }> {
  const readsFile = path.join(set.reads, "app-reads", `${pour.id}.json`), lookFile = path.join(set.reads, "photo-looks", `${pour.id}.json`);
  const reads = readJson<Record<string, unknown>>(readsFile), photo = readFileSync(path.join(set.pours, `${pour.id}.jpg`));
  let missing = 0;
  const cache = requestReadCache(pour.id, { get: async (k) => structuredClone(reads[k] ?? null), set: async () => {} });
  const notSaved = async (): Promise<never> => { missing++; throw new Error("This reading is not saved"); };
  const row = { id: pour.id, seconds: 0, resumed: true, usage: [] }, flags = flagsSchema.safeParse(plain.answer);
  let prepared;
  try { prepared = await findPills(photo); }
  catch (error) { if (!(error instanceof SegmentationError)) throw error; return { ...row, missing, retake: error.code }; }
  let proof: unknown = null;
  const result = await runBottleCheck({ mediaType: "image/jpeg", base64: "" }, photo, async () => {}, () => {}, {
    prepared, checkAnyway: true, onProof: (pills, bottle) => { proof = { pills, bottle }; }, label: { ndc: pour.labelNdc, drugName: pour.labelName }, readPill: cache("pill", notSaved), readPillGroup: cache("group", notSaved),
    readPhoto: existsSync(lookFile) ? async () => readJson<AiPhotoReading>(lookFile) : cache("photo", notSaved),
    readFlags: async () => { if (off || !flags.success) throw new Error("no flags"); return flags.data; },
  });
  return { ...row, missing, proof, held: result?.earlier?.held ?? false, decision: result?.decision.verdict, pills: (result?.pills ?? []).map((p) => ({ box: p.box, state: bottleDisplayState(p) })),
    notes: (result?.pills ?? []).map((p) => [p.number, p.result.pill.imprintSides.join("/"), p.aiFlag ?? false, p.result.reasons[0]]) };
}
for (const set of SETS.filter((s) => s.name === only)) {
  const key = readJson<Key>(set.key), pours = key.pours.filter((p) => p.id >= set.from && p.id <= set.to).filter((_, i) => i % of === part);
  const n = { wrong: 0, right: 0, wrongRed: 0, wrongFine: 0, wrongRedPlain: 0, rightRed: 0, rightFine: 0, rightCantTell: 0, rightRedPlain: 0, missing: 0 }, list: string[] = [];
  for (const pour of pours) {
    const plain = readJson<PlainRow>(path.join(set.plain, "plain", `${pour.id}.json`)), row = await replay(pour, set, plain);
    saveJson(path.join(outDir, "app", `${pour.id}.json`), row); n.missing += row.missing;
    const app: Scored = scoreApp(pour, row, key, usdOf), ai = scorePlain(pour, plain, key, usdOf);
    pour.pills.forEach((k, i) => {
      const told = app.told[i];
      if (k.role === "wrong") { n.wrong++; if (told === "red") n.wrongRed++; else list.push(`${pour.id} wrong: ${told} (plain ${ai.told[i]})`); if (told === "fine") n.wrongFine++; if (ai.told[i] === "red") n.wrongRedPlain++; }
      else { n.right++; if (told === "red") { n.rightRed++; list.push(`${pour.id} right pill red (plain ${ai.told[i]})`); } if (told === "fine") n.rightFine++; if (told === "cantTell") n.rightCantTell++; if (ai.told[i] === "red") n.rightRedPlain++; }
    });
  }
  saveJson(path.join(outDir, `${set.name}${of > 1 ? `-${part}` : ""}.json`), { ...n, list });
  console.log(set.name, JSON.stringify(n)); console.log(list.join("\n"));
}
