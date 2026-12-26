// Step 6: every number in research/pour/RESULT.md, rebuilt from saved answers. No AI, no network, $0.
// Usage: npx tsx scripts/pour-test/6-score.mts [key.json] [answers dir] [count or range] [out.json]
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pickPours, readJson, saveJson, usdOf, type Key } from "./common";
import { percentile, scoreApp, scorePlain, table, type AppRow, type PlainRow, type Row, type Scored } from "./score-lib";

const [keyFile = "research/pour/key.json", dir = "research/pour/answers", count, out = "research/pour/score.json"] = process.argv.slice(2);
const key = readJson<Key>(keyFile), pours = pickPours(key.pours, count ?? String(readdirSync(path.join(dir, "app")).filter((f) => f.endsWith(".json")).length));
const load = <T extends { sha256: string }>(kind: string): T[] => pours.map((p) => {
  const row = readJson<T>(path.join(dir, kind, `${p.id}.json`));
  if (row.sha256 !== p.sha256) throw new Error(`${kind} ${p.id}: answer is for another photo`);
  return row;
});
const app = load<AppRow & { sha256: string }>("app").map((r) => scoreApp(pours.find((p) => p.id === r.id)!, r, key, usdOf));
const plain = load<PlainRow & { sha256: string }>("plain").map((r) => scorePlain(pours.find((p) => p.id === r.id)!, r, key, usdOf));
const rows = { app: table(pours, app, key.seed), plain: table(pours, plain, key.seed) };
type SpendLine = { id: number; pour: string; reserved?: number; usd?: number };
const logs = readdirSync(dir).filter((f) => /^spend.*\.jsonl$/.test(f)).map((file) => {
  const lines = readFileSync(path.join(dir, file), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as SpendLine);
  const settled = lines.filter((l) => l.usd !== undefined), known = new Set(settled.map((l) => l.id)), open = lines.filter((l) => l.reserved !== undefined && !known.has(l.id));
  return { file, settled, open };
});
const settledLines = logs.flatMap((l) => l.settled), unreported = logs.reduce((s, l) => s + l.open.length, 0);
const settledUsd = settledLines.reduce((s, l) => s + (l.usd ?? 0), 0);
/** Everything paid for a pour, from the spend log: a pour that was picked up again has paid readings its last answer does not list. */
const paid = (id: string, plainAi: boolean): number => logs.filter((l) => l.file.startsWith("spend-plain") === plainAi).flatMap((l) => l.settled).reduce((s, l) => s + (l.pour === id ? l.usd ?? 0 : 0), 0);
const usage = (s: Scored[], plainAi: boolean): object => {
  const seconds = s.flatMap((r) => (r.seconds === null ? [] : [r.seconds])), usd = s.map((r) => paid(r.id, plainAi));
  return { timedPours: seconds.length, secondsMiddle: percentile(seconds, 0.5), seconds95: percentile(seconds, 0.95), usdMiddle: percentile(usd, 0.5), usd95: percentile(usd, 0.95), usdTotal: usd.reduce((a, b) => a + b, 0) };
};
const cost = { app: usage(app, false), plain: usage(plain, true) };
/** A dropped request most likely cost nothing. The bound bills each one like the dearest finished request in its own log. */
const droppedUsd = logs.reduce((s, l) => s + l.open.length * Math.max(...l.settled.map((x) => x.usd ?? 0)), 0);
const spend = { settledUsd, unreported, boundUsd: settledUsd + droppedUsd };
/** Not in the frozen rules, added after the results were seen: the same table with other marks counted as red. */
const recount = (change: (state: string, print: readonly string[]) => string): Row[] => table(pours, load<AppRow & { sha256: string }>("app").map((r) =>
  scoreApp(pours.find((p) => p.id === r.id)!, { ...r, pills: r.pills?.map((m) => ({ ...m, state: change(m.state, (m as typeof m & { print: string[] }).print) })) }, key, usdOf)), key.seed);
const after = {
  redOrLooksDifferent: recount((state) => (state === "odd" ? "mismatch" : state)),
  cantTellAndNoPrintSeen: recount((state, print) => (["unsure", "odd", "faceDown"].includes(state) && print.length === 0 ? "mismatch" : "unsure")),
};
const pct = (v: number): string => `${(v * 100).toFixed(1)}%`;
const cell = ({ range: r }: Row): string => `${r.k} of ${r.n} = ${pct(r.rate)} (${pct(r.low)} to ${pct(r.high)})`;
console.log(`| ${pours.length} pours | Second Look | Plain AI | 95% range from |\n|---|---|---|---|`);
rows.app.forEach((r, i) => console.log(`| ${r.name} | ${cell(r)} | ${cell(rows.plain[i])} | ${r.method} |`));
console.log(JSON.stringify(cost, null, 1), "\nspend", JSON.stringify(spend));
console.log("Added after the results were seen, Second Look only:");
for (const [name, list] of Object.entries(after)) for (const r of list.slice(0, 1).concat(list.filter((x) => /^Right pills falsely|^Clean pour|wrong pill ringed red$/.test(x.name)))) console.log(`${name} | ${r.name} | ${cell(r)}`);
saveJson(out, { pours: pours.length, rows, cost, spend, after, perPour: pours.map((p, i) => ({ id: p.id, kind: p.kind, wrong: p.pills.findIndex((k) => k.role === "wrong"), app: app[i], plain: plain[i] })) });
if (!existsSync(out)) process.exitCode = 1;
