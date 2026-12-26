// Tuning on known pours: a replay scored by the finished test's own rules, next to the finished test. $0.
// Usage: tsx 10-compare.mts <key.json> <old answers dir> <new answers dir> [list]
import { existsSync } from "node:fs";
import path from "node:path";
import { readJson, usdOf, type Key } from "./common";
import { scoreApp, table, type AppPill, type AppRow, type Scored } from "./score-lib";

type Reads = { firstImprint?: string[]; secondImprint?: string[]; firstConfidence?: number; secondConfidence?: number };
type Mark = AppPill & { print: string[]; printConfidence: number; verdict: string; odd: unknown; doubleRead: Reads | null };
type Row = Omit<AppRow, "pills"> & { missing?: number; pills?: Mark[] };

const KNOWN = 70;
const [keyFile, oldDir, newDir, list] = process.argv.slice(2), key = readJson<Key>(keyFile);
const pours = key.pours.slice(0, KNOWN).filter((p) => existsSync(path.join(newDir, "app", `${p.id}.json`)));
const load = (dir: string): Row[] => pours.map((p) => readJson<Row>(path.join(dir, "app", `${p.id}.json`)));
const score = (rows: Row[]): Scored[] => rows.map((r, i) => scoreApp(pours[i], r, key, usdOf));
const after = load(newDir), was = score(load(oldDir)), now = score(after);
const rows = [table(pours, was, key.seed), table(pours, now, key.seed)];
rows[0].forEach((r, i) => console.log(r.name.padEnd(48), `${r.range.k}/${r.range.n}`.padEnd(10), `${rows[1][i].range.k}/${rows[1][i].range.n}`));
console.log(pours.length, "pours, readings not saved:", after.reduce((sum, r) => sum + (r.missing ?? 0), 0));

/** Every wrong pill that isn't red, and every right pill that is. */
if (list) pours.forEach((p, n) => p.pills.forEach((k, i) => {
  const told = now[n].told[i];
  if (k.role === "wrong" ? told === "red" : told !== "red") return;
  const [x, y, w, h] = k.box;
  const mark = after[n].pills?.find(({ box: b }) => {
    const cx = (b.x + b.width / 2) * key.width, cy = (b.y + b.height / 2) * key.height;
    return cx >= x && cx <= x + w && cy >= y && cy <= y + h;
  });
  const d = mark?.doubleRead, reads = d ? `${d.firstImprint}@${d.firstConfidence} / ${d.secondImprint}@${d.secondConfidence}` : "";
  console.log(p.id, p.kind, k.role, `${was[n].told[i]}→${told}`, mark?.verdict, mark?.odd ? "odd" : "", JSON.stringify(mark?.print), mark?.printConfidence, reads);
}));
