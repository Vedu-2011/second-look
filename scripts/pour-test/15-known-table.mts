// Known pours, practice: the replay of p001 to p100 scored by the finished tests' own rules, next to what was saved before. $0.
// Usage: tsx 15-known-table.mts <new answers dir> <out.json>
import path from "node:path";
import { pickPours, readJson, saveJson, usdOf, type Key, type KeyPour } from "./common";
import { scoreApp, table, type AppRow, type Row, type Scored, type Told } from "./score-lib";

type Saved = AppRow & { missing?: number };
const [newDir, out] = process.argv.slice(2), key = readJson<Key>("research/pour/key.json");
const load = (pours: readonly KeyPour[], dir: string): Saved[] => pours.map((p) => readJson<Saved>(path.join(dir, "app", `${p.id}.json`)));
const score = (pours: readonly KeyPour[], rows: readonly Saved[]): Scored[] => rows.map((r, i) => scoreApp(pours[i], r, key, usdOf));
/** The frozen rules count "Looks different" as "can't tell". This row counts it as caught, as pour-2 also reported. */
const orOdd = (rows: readonly Saved[]): Saved[] => rows.map((r) => ({ ...r, pills: r.pills?.map((p) => (p.state === "odd" ? { ...p, state: "mismatch" } : p)) }));
const all = pickPours(key.pours, "1-100"), now = load(all, newDir);
const text = ({ range: r }: Row): string => `${r.k} of ${r.n}`.padEnd(12);

const old: readonly [string, Saved[]][] = [["saved p001-070 (old app)", load(pickPours(key.pours, "1-70"), "research/pour/answers")], ["saved p071-100 (pour-2)", load(pickPours(key.pours, "71-100"), "research/pour-2/answers")]];
const groups: { name: string; rows: Row[]; odd: Row[] }[] = [
  { name: "NOW p001-100", rows: table(all, score(all, now), key.seed), odd: table(all, score(all, orOdd(now)), key.seed) },
  ...["1-70", "71-100"].map((range, i) => { const pours = pickPours(key.pours, range), rows = load(pours, newDir); return { name: `NOW ${range}`, rows: table(pours, score(pours, rows), key.seed), odd: table(pours, score(pours, orOdd(rows)), key.seed) }; }),
  ...old.map(([name, rows], i) => { const pours = pickPours(key.pours, ["1-70", "71-100"][i]); return { name, rows: table(pours, score(pours, rows), key.seed), odd: table(pours, score(pours, orOdd(rows)), key.seed) }; }),
];
console.log("Known pours, practice".padEnd(48), groups.map((g) => g.name).join(" | "));
groups[0].rows.forEach((r, i) => console.log(r.name.padEnd(48), groups.map((g) => text(g.rows[i])).join(" ")));
for (const i of [0, 8]) console.log(`${groups[0].rows[i].name} or "Looks different"`.padEnd(48), groups.map((g) => text(g.odd[i])).join(" "));
console.log("readings not saved:", now.reduce((s, r) => s + (r.missing ?? 0), 0), "in", now.filter((r) => r.missing).length, "pours");
const before = [...score(pickPours(key.pours, "1-70"), old[0][1]), ...score(pickPours(key.pours, "71-100"), old[1][1])], after = score(all, now);
all.forEach((p, n) => p.pills.forEach((k, i) => {
  const [a, b]: [Told, Told] = [before[n].told[i], after[n].told[i]];
  if ((k.role === "wrong" && n >= 70 && a !== b) || (k.role === "right" && b === "red")) console.log(p.id, k.role, k.ndc, `${a} -> ${b}`);
}));
saveJson(out, { label: "Known pours, practice", groups });
