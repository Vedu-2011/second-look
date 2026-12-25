// Why did pour mode say "can't tell"? Counts one cause per pill from saved answers. No AI, no network, $0.
// Only the known pours: the count is capped at 70, so p071 to p100 are never looked at here.
// Usage: npx tsx scripts/pour-test/7-why.mts [answers dir] [out.json]
import path from "node:path";
import { compareImprint, tokenizeImprint } from "../../src/lib/match/imprint";
import { borderline } from "../../src/lib/bottle/double-read";
import type { PillReading } from "../../src/lib/verdict-engine";
import { readJson, saveJson, type Key } from "./common";
import { scoreApp, type AppPill, type AppRow } from "./score-lib";

const KNOWN = 70, CLEAR = 0.7;
const [dir = "research/pour/answers", out] = process.argv.slice(2);
type Read = AppPill & { print: string[]; printConfidence: number; expected: string | null; warning: string | null; odd: string | null; doubleRead: { agreed: boolean; secondImprint: string[] } | null };
const key = readJson<Key>("research/pour/key.json"), pours = key.pours.slice(0, KNOWN);

function cause(p: Read): string {
  if (!tokenizeImprint(p.print).length) return p.state === "faceDown" ? "1 no print seen (marked face down)" : "1 no print seen";
  const same = compareImprint(p.expected, p.print, false).result === "exact" ? "right print" : "other print";
  if (p.printConfidence >= CLEAR) return `5 ${same}, clear, but ${p.warning ? "color or shape differs from the FDA record" : "still not enough"}`;
  if (p.doubleRead) return p.doubleRead.agreed ? `4 ${same}, two reads agreed on part of the print` : `3 ${same}, second read did not agree`;
  const wouldAsk = borderline({ imprintSides: p.print, imprintConfidence: p.printConfidence, pillVisible: true } as PillReading);
  return `2 ${same}, not clear, ${wouldAsk ? "no second read left" : "too unsure for a second read"}`;
}
const counts: Record<"right" | "wrong", Record<string, number>> = { right: {}, wrong: {} };
const list: object[] = [];
for (const pour of pours) {
  const row = readJson<Omit<AppRow, "pills"> & { pills?: Read[] }>(path.join(dir, "app", `${pour.id}.json`));
  const told = scoreApp(pour, row, key, () => 0).told;
  pour.pills.forEach((k, i) => {
    if (told[i] !== "cantTell") return;
    const [x, y, w, h] = k.box;
    const at = (row.pills ?? []).find((p) => { const a = (p.box.x + p.box.width / 2) * key.width, b = (p.box.y + p.box.height / 2) * key.height; return a >= x && a <= x + w && b >= y && b <= y + h; });
    if (!at) return;
    const why = cause(at);
    counts[k.role][why] = (counts[k.role][why] ?? 0) + 1;
    list.push({ pour: pour.id, role: k.role, why, print: at.print, confidence: at.printConfidence, expected: at.expected });
  });
}
for (const role of ["wrong", "right"] as const) {
  console.log(`\n${role}: ${Object.values(counts[role]).reduce((a, b) => a + b, 0)}`);
  for (const [why, n] of Object.entries(counts[role]).sort()) console.log(String(n).padStart(4), why);
}
if (out) saveJson(out, { counts, list });
