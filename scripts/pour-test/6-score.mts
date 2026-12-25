// Step 6: every number in research/pour/RESULT.md, rebuilt from saved answers. No AI, no network, $0.
// Usage: npx tsx scripts/pour-test/6-score.mts [key.json] [answers dir] [count] [out.json]
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { readJson, saveJson, usdOf, type Key } from "./common";
import { percentile, scoreApp, scorePlain, table, type AppRow, type PlainRow, type Row, type Scored } from "./score-lib";

const [keyFile = "research/pour/key.json", dir = "research/pour/answers", count, out = "research/pour/score.json"] = process.argv.slice(2);
const key = readJson<Key>(keyFile), pours = key.pours.slice(0, count ? Number(count) : readdirSync(path.join(dir, "app")).filter((f) => f.endsWith(".json")).length);
const load = <T extends { sha256: string }>(kind: string): T[] => pours.map((p) => {
  const row = readJson<T>(path.join(dir, kind, `${p.id}.json`));
  if (row.sha256 !== p.sha256) throw new Error(`${kind} ${p.id}: answer is for another photo`);
  return row;
});
const app = load<AppRow & { sha256: string }>("app").map((r) => scoreApp(pours.find((p) => p.id === r.id)!, r, key, usdOf));
const plain = load<PlainRow & { sha256: string }>("plain").map((r) => scorePlain(pours.find((p) => p.id === r.id)!, r, key, usdOf));
const rows = { app: table(pours, app, key.seed), plain: table(pours, plain, key.seed) };
const usage = (s: Scored[]): object => {
  const seconds = s.flatMap((r) => (r.seconds === null ? [] : [r.seconds])), usd = s.map((r) => r.usd);
  return { timedPours: seconds.length, secondsMiddle: percentile(seconds, 0.5), seconds95: percentile(seconds, 0.95), usdMiddle: percentile(usd, 0.5), usd95: percentile(usd, 0.95), usdTotal: usd.reduce((a, b) => a + b, 0) };
};
const cost = { app: usage(app), plain: usage(plain) };
/** Settled lines plus the full reservation of any request that never reported back. */
const logs = readdirSync(dir).filter((f) => /^spend.*\.jsonl$/.test(f)).map((f) => {
  const lines = readFileSync(path.join(dir, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { id: number; reserved?: number; usd?: number });
  const settled = new Set(lines.filter((l) => l.usd !== undefined).map((l) => l.id));
  return { file: f, usd: lines.reduce((s, l) => s + (l.usd ?? (settled.has(l.id) ? 0 : l.reserved ?? 0)), 0), unreported: lines.filter((l) => l.reserved !== undefined && !settled.has(l.id)).length };
});
const pct = (v: number): string => `${(v * 100).toFixed(1)}%`;
const cell = ({ range: r }: Row): string => `${r.k} of ${r.n} = ${pct(r.rate)} (${pct(r.low)} to ${pct(r.high)})`;
console.log(`| ${pours.length} pours | Second Look | Plain AI | 95% range from |\n|---|---|---|---|`);
rows.app.forEach((r, i) => console.log(`| ${r.name} | ${cell(r)} | ${cell(rows.plain[i])} | ${r.method} |`));
console.log(JSON.stringify(cost, null, 1), "\nspend logs", JSON.stringify(logs), "total $" + logs.reduce((s, l) => s + l.usd, 0).toFixed(4));
saveJson(out, { pours: pours.length, rows, cost, logs, perPour: pours.map((p, i) => ({ id: p.id, kind: p.kind, wrong: p.pills.findIndex((k) => k.role === "wrong"), app: app[i], plain: plain[i] })) });
if (!existsSync(out)) process.exitCode = 1;
