// Pour test 4, step 1: what plain AI flagged on p001 to p130, next to our reader. Saved answers only: no AI, no network, $0.
// Usage: npx tsx scripts/pour-test/17-plain-flags.mts
import { existsSync } from "node:fs";
import path from "node:path";
import { readJson, saveJson, usdOf, type Key } from "./common";
import { scoreApp, scorePlain, type AppRow, type PlainRow } from "./score-lib";

const SETS = [["research/pour/key.json", "research/pour/answers"], ["research/pour/key.json", "research/pour-2/answers"], ["research/pour-3/key.json", "research/pour-3/answers"]] as const;
const rows = SETS.flatMap(([keyFile, dir]) => {
  const key = readJson<Key>(keyFile);
  return key.pours.flatMap((pour) => {
    const plainFile = path.join(dir, "plain", `${pour.id}.json`), appFile = path.join(dir, "app", `${pour.id}.json`);
    if (!existsSync(plainFile) || !existsSync(appFile)) return [];
    const plain = scorePlain(pour, readJson<PlainRow>(plainFile), key, usdOf), app = scoreApp(pour, readJson<AppRow>(appFile), key, usdOf);
    const wrong = pour.pills.findIndex((k) => k.role === "wrong"), right = pour.pills.flatMap((k, i) => (k.role === "right" ? [i] : []));
    return [{ dir, id: pour.id, kind: pour.kind, wrongPlain: wrong < 0 ? null : plain.told[wrong], wrongApp: wrong < 0 ? null : app.told[wrong], right: right.length,
      rightRedPlain: right.filter((i) => plain.told[i] === "red").length, rightRedApp: right.filter((i) => app.told[i] === "red").length, extraRedPlain: plain.extraRed }];
  });
});
for (const [, dir] of SETS) {
  const set = rows.filter((r) => r.dir === dir), wrong = set.filter((r) => r.wrongPlain);
  const sum = (f: (r: (typeof rows)[number]) => number): number => set.reduce((s, r) => s + f(r), 0);
  console.log(dir, "| pours", set.length, "| wrong", wrong.length, "plain red", wrong.filter((r) => r.wrongPlain === "red").length, "plain fine", wrong.filter((r) => r.wrongPlain === "fine").length, "app red", wrong.filter((r) => r.wrongApp === "red").length,
    "either red", wrong.filter((r) => r.wrongPlain === "red" || r.wrongApp === "red").length, "| right", sum((r) => r.right), "plain red", sum((r) => r.rightRedPlain), "app red", sum((r) => r.rightRedApp), "plain marks on no pill", sum((r) => r.extraRedPlain));
}
console.log("pours where plain AI flagged a right pill, or missed the wrong one:");
for (const r of rows.filter((x) => x.rightRedPlain || x.extraRedPlain || (x.wrongPlain && x.wrongPlain !== "red"))) console.log(JSON.stringify(r));
saveJson("research/pour-4/plain-flags.json", rows);
