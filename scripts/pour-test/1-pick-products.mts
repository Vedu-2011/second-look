// Step 1: which pills go in which pour. No AI and no pill is looked at here: only the NIH index, the camera name inside
// each photo file, and FDA records. Rule in words: research/pour/PROTOCOL.md. Resumable; prints one line per batch.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { drugGroup, lookupNdc } from "../../src/lib/fda/rxnav";
import type { Product } from "../../src/lib/fda/types";
import { compareFdaColors, colorsFromCodes } from "../../src/lib/match/color";
import { compareImprint } from "../../src/lib/match/imprint";
import { compareShapes, shapeFromCode } from "../../src/lib/match/shape";
import { shuffled } from "../../src/lib/research";

export const SEED = 20261225, CAMERA = "Canon PowerShot G10", BASE = "https://data.lhncbc.nlm.nih.gov/public/Pills/";
/** "dev" picks a few pours from the development set in the same way. They are for tuning and are never scored. */
const DEV = process.argv[2] === "dev";
const [POURS, WRONG, LOOKALIKE, POOL] = DEV ? [10, 6, 3, 60] : [100, 60, 30, 280], MIN_MM = 5, MAX_MM = 23, SIZE_ALIKE_MM = 3;
const STATE = `research/data/pour/pick-state${DEV ? "-dev" : ""}.json`, OUT = `research/pour/products${DEV ? "-dev" : ""}.json`;

type Entry = { ndc: string; product: Product; generic: string; sameDrug: Product[]; photos: string[] };
type State = { checked: Record<string, { skip: string } | { entry: Entry }> };
const json = <T,>(p: string, fallback: T): T => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return fallback; } };
const save = (p: string, v: unknown) => { writeFileSync(p + ".tmp", JSON.stringify(v, null, 1) + "\n"); renameSync(p + ".tmp", p); };
mkdirSync("research/data/pour", { recursive: true });

type Cohort = { images: { product: Product; generic: string }[] };
const old = [json<Cohort>("research/out/cohort.json", { images: [] }), json<Cohort>("research/out/holdout-cohort.json", { images: [] })].flatMap((c) => c.images);
if (old.length !== 350) throw new Error(`Expected 200 + 150 earlier photos, found ${old.length}`);
const devNdcs = [...new Set(json<{ images: { ndc: string }[] }>("research/out/cohort.json", { images: [] }).images.map((i) => i.ndc))].sort();
const usedCodes = new Set(DEV ? [] : old.map((i) => i.product.productCode));
const sameImprint = (a: Product, b: Product) => compareImprint(a.imprintRaw, b.imprintRaw).result === "exact" || compareImprint(b.imprintRaw, a.imprintRaw).result === "exact";
/** The same physical pill sold under another company's code would not be a new pill. */
const aliasOfOld = (p: Product, generic: string) => !DEV && old.some((i) => i.generic === generic && sameImprint(i.product, p));

const photosByNdc = new Map<string, string[]>(), parts = new Map<string, Set<string>>();
for (const line of readFileSync("research/data/directory_consumer_grade_images.txt", "latin1").split(/\r?\n/)) {
  const [ndc, part, path, type] = line.split("|");
  if (type !== "C3PI_Test" || !path?.toLowerCase().endsWith(".jpg")) continue;
  photosByNdc.set(ndc, [...(photosByNdc.get(ndc) ?? []), path]);
  parts.set(ndc, (parts.get(ndc) ?? new Set()).add(part));
}
const order = shuffled(DEV ? devNdcs : [...photosByNdc.keys()].sort().filter((n) => !usedCodes.has(n.slice(0, 9))), SEED);
export const photoUrl = (path: string) => BASE + path.split("/").map(encodeURIComponent).join("/");

async function camera(path: string): Promise<string> {
  const r = await fetch(photoUrl(path), { headers: { range: "bytes=0-2047" }, signal: AbortSignal.timeout(20_000) });
  if (r.status !== 206) { await r.body?.cancel(); throw new Error(`photo header ${r.status}`); }
  return Buffer.from(await r.arrayBuffer()).toString("latin1");
}
async function check(ndc: string): Promise<{ skip: string } | { entry: Entry }> {
  if (parts.get(ndc)!.size !== 1) return { skip: "more than one part" };
  const found = await lookupNdc(ndc), p = found.product;
  if (!p?.imprintRaw.trim()) return { skip: "no FDA record with an imprint" };
  if (usedCodes.has(p.productCode)) return { skip: "in an earlier test set" };
  if (!p.shapeCode || !p.colorCodes.length) return { skip: "no FDA color or shape" };
  if (!p.sizeMm || p.sizeMm < MIN_MM || p.sizeMm > MAX_MM) return { skip: "no usable FDA size" };
  const headers = await Promise.all(photosByNdc.get(ndc)!.map(async (path) => ({ path, text: await camera(path) })));
  const photos = headers.filter((h) => h.text.includes(CAMERA)).map((h) => h.path).sort();
  if (photos.length !== 2) return { skip: `${photos.length} photos from the chosen camera, not 2` };
  const group = await drugGroup(p.rxcui);
  if (!group) return { skip: "no drug group" };
  if (aliasOfOld(p, group.generic.rxcui)) return { skip: "same pill as an earlier test set, other code" };
  return { entry: { ndc, product: p, generic: group.generic.rxcui, sameDrug: group.products, photos } };
}

const state = json<State>(STATE, { checked: {} });
const eligibleSoFar = () => {
  const out: Entry[] = [];
  for (const ndc of order) {
    const c = state.checked[ndc];
    if (!c) break;
    if ("entry" in c && !out.some((e) => e.product.productCode === c.entry.product.productCode || (e.generic === c.entry.generic && sameImprint(e.product, c.entry.product)))) out.push(c.entry);
    if (out.length === POOL) break;
  }
  return out;
};
const t0 = Date.now();
while (eligibleSoFar().length < POOL) {
  const todo = order.filter((n) => !state.checked[n]).slice(0, 32);
  if (!todo.length) break;
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < todo.length) {
      const ndc = todo[next++];
      for (let attempt = 0; ; attempt++) {
        try { state.checked[ndc] = await check(ndc); break; }
        catch (e) { if (attempt === 2) { state.checked[ndc] = { skip: `lookup failed: ${e instanceof Error ? e.message : "unknown"}` }; break; } await new Promise((r) => setTimeout(r, 800 * (attempt + 1))); }
      }
    }
  }));
  save(STATE, state);
  console.log(`${eligibleSoFar().length}/${POOL} usable, ${Object.keys(state.checked).length} checked, ${Math.round((Date.now() - t0) / 1000)} s`);
}

const pool = eligibleSoFar();
const shapeOf = (p: Product) => shapeFromCode(p.shapeCode);
const sameFamily = (a: Product, b: Product) => ["exact", "close"].includes(compareShapes(shapeOf(a), shapeOf(b)));
const sameColors = (a: Product, b: Product) => [...a.colorCodes].sort().join() === [...b.colorCodes].sort().join();
/** A wrong pill must really be wrong: another medicine or strength, and its print is on no version of the label's medicine. */
const trulyWrong = (label: Entry, pill: Entry) => label.generic !== pill.generic && ![label.product, ...label.sameDrug].some((p) => sameImprint(p, pill.product));
const lookAlike = (a: Entry, b: Entry) => trulyWrong(a, b) && sameColors(a.product, b.product) && sameFamily(a.product, b.product) && Math.abs(a.product.sizeMm! - b.product.sizeMm!) <= SIZE_ALIKE_MM;
const looksDifferent = (a: Entry, b: Entry) => trulyWrong(a, b) && (compareFdaColors(a.product, colorsFromCodes(b.product.colorCodes)) === "different" || compareShapes(shapeOf(a.product), shapeOf(b.product)) === "different");

const used = new Set<string>(), take = (e: Entry) => { used.add(e.ndc); return e; };
const free = () => pool.filter((e) => !used.has(e.ndc));
type Plan = { kind: "alike" | "different" | "none"; label: Entry; wrong?: Entry };
const alike: Plan[] = [], different: Plan[] = [], none: Plan[] = [];
for (const label of pool) {
  if (alike.length === LOOKALIKE) break;
  if (used.has(label.ndc)) continue;
  const wrong = free().find((b) => b !== label && lookAlike(label, b));
  if (wrong) alike.push({ kind: "alike", label: take(label), wrong: take(wrong) });
}
while (different.length < WRONG - LOOKALIKE) {
  const [label, ...rest] = free(), wrong = rest.find((b) => looksDifferent(label, b));
  if (!label || !wrong) throw new Error("Not enough products for the different-looking pours");
  different.push({ kind: "different", label: take(label), wrong: take(wrong) });
}
while (none.length < POURS - WRONG) { const [label] = free(); if (!label) throw new Error("Not enough products"); none.push({ kind: "none", label: take(label) }); }
if (alike.length < LOOKALIKE) throw new Error(`Only ${alike.length} look-alike pours`);
// Every block of 10 pours is 3 look-alike, 3 different, 4 with no wrong pill, so stopping at any ten keeps the 60/40 split.
const plans = Array.from({ length: POURS / 10 }, (_, b) => shuffled([...alike.slice(b * 3, b * 3 + 3), ...different.slice(b * 3, b * 3 + 3), ...none.slice(b * 4, b * 4 + 4)], SEED + b)).flat();
const slim = ({ ndc, product, generic, photos }: Entry) => ({ ndc, generic, title: product.title, imprint: product.imprintRaw, colorCodes: product.colorCodes, colorText: product.colorText, shape: shapeOf(product), sizeMm: product.sizeMm, productCode: product.productCode, photos: photos.map(photoUrl) });
const skips: Record<string, number> = {};
for (const ndc of order) { const c = state.checked[ndc]; if (c && "skip" in c) { const k = c.skip.replace(/^lookup failed.*/, "lookup failed").replace(/^\d+ photos/, "wrong number of photos"); skips[k] = (skips[k] ?? 0) + 1; } }
save(OUT, { seed: SEED, camera: CAMERA, checked: Object.keys(state.checked).length, usable: pool.length, skips, pours: plans.map((p, i) => ({ id: `p${String(i + 1).padStart(3, "0")}`, kind: p.kind, label: slim(p.label), ...(p.wrong ? { wrong: slim(p.wrong) } : {}) })) });
console.log("saved", OUT, "products used", used.size, skips);
