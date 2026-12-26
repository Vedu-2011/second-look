// Tuning on known pours after the close-up changed: keep the saved readings we can, drop the ones that must be asked again.
// p001 to p014 start empty. In every other pour only the wrong pill's own close-up readings are dropped. $0, no reader called.
// Then 4-run-app.mts with the new folder pays only for what is missing.
// Usage: tsx 13-fresh-reads.mts <key.json> <pour dir> <tune dir> <new tune dir> <part> <parts>
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { DEFAULT_VISION_MODEL } from "../../src/lib/ai/client";
import { secondReadImage } from "../../src/lib/bottle/double-read";
import { segmentBottle } from "../../src/lib/bottle/segment";
import { key as storeKey } from "../../src/lib/redis";
import { readJson, saveJson, type Key } from "./common";

const [keyFile, pourDir, from, to, part, parts] = process.argv.slice(2);
const KNOWN = 70, ALL_NEW = 14;
const key = readJson<Key>(keyFile);
mkdirSync(path.join(to, "photo-looks"), { recursive: true });
/** The same name read-cache.ts gives a reading, without its count. */
const nameOf = (id: string, crop: Buffer): string => storeKey(`read:${createHash("sha256").update(`${id}\npill\n${DEFAULT_VISION_MODEL}\nimage/png\n`).update(crop.toString("base64")).digest("hex")}`);
for (const [i, pour] of key.pours.slice(0, KNOWN).entries()) {
  if (i % Number(parts) !== Number(part)) continue;
  const look = path.join(from, "photo-looks", `${pour.id}.json`), target = path.join(to, "app-reads", `${pour.id}.json`);
  if (existsSync(look)) copyFileSync(look, path.join(to, "photo-looks", `${pour.id}.json`));
  if (i < ALL_NEW || existsSync(target)) continue;
  const wrong = pour.pills.find((p) => p.role === "wrong");
  const reads = readJson<Record<string, unknown>>(path.join(from, "app-reads", `${pour.id}.json`));
  if (!wrong) { saveJson(target, reads); continue; }
  const found = await segmentBottle(readFileSync(path.join(pourDir, `${pour.id}.jpg`))), [x, y, w, h] = wrong.box;
  const at = found.boxes.findIndex((b) => { const cx = (b.x + b.width / 2) * key.width, cy = (b.y + b.height / 2) * key.height; return cx >= x && cx <= x + w && cy >= y && cy <= y + h; });
  if (at < 0) { console.log(pour.id, "the wrong pill is not a separate pill, nothing dropped"); saveJson(target, reads); continue; }
  const names = [nameOf(pour.id, found.crops[at]), nameOf(pour.id, await secondReadImage(found.crops[at]))];
  const kept = Object.fromEntries(Object.entries(reads).filter(([k]) => !names.some((n) => k.startsWith(n))));
  console.log(pour.id, "dropped", Object.keys(reads).length - Object.keys(kept).length, "of", Object.keys(reads).length);
  saveJson(target, kept);
}
