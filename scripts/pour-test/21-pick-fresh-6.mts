// Pour test 6, step 1: about 20 products that none of our tests has seen. Works only from files already here: no network, no AI.
// The first tests used up the products whose photos were looked up. The FDA records of other makers of the same medicines were
// saved along with them, and many of those have public pill photos in the same library (C3PI_Test). Those are the candidates.
// Rule in words: research/POUR-6-PLAN.md. Usage: tsx 21-pick-fresh-6.mts
import { readFileSync } from "node:fs";
import type { Product } from "../../src/lib/fda/types";
import { compareFdaColors, colorsFromCodes } from "../../src/lib/match/color";
import { compareImprint } from "../../src/lib/match/imprint";
import { compareShapes, shapeFromCode } from "../../src/lib/match/shape";
import { shuffled } from "../../src/lib/research";
import { readJson, saveJson } from "./common";

const SEED = 20270101, FIRST = 181, ALIKE = 4, DIFFERENT = 4, NONE = 4, SIZE_ALIKE_MM = 3;
type Pill = { ndc: string; productCode: string; generic: string; imprint: string };
type Old = { label: Pill; wrong?: Pill };
type Seen = { ndc: string; generic: string; product: Product };
type Entry = { ndc: string; generic: string; product: Product; sameDrug: Product[]; files: string[] };

const samePrint = (a: string, b: string): boolean => compareImprint(a, b).result === "exact" || compareImprint(b, a).result === "exact";
const earlier = ["pour/products", "pour/products-dev", "pour-3/products", "pour-4/products", "pour-5/products"].flatMap((f) => readJson<{ pours: Old[] }>(`research/${f}.json`).pours).flatMap((p) => [p.label, ...(p.wrong ? [p.wrong] : [])]);
const single = ["cohort", "holdout-cohort"].flatMap((f) => readJson<{ images: Seen[] }>(`research/out/${f}.json`).images);
const seen: Pill[] = [...earlier, ...single.map((i) => ({ ndc: i.ndc, productCode: i.product.productCode, generic: i.generic, imprint: i.product.imprintRaw }))];
const checked = readJson<{ checked: Record<string, { entry?: { product: Product; generic: string; sameDrug: Product[] } }> }>("research/data/pour/pick-state.json").checked;
const records = new Map<string, { product: Product; generic: string; sameDrug: Product[] }>();
for (const { entry } of Object.values(checked)) for (const product of entry?.sameDrug ?? []) if (product.productCode && !records.has(product.productCode)) records.set(product.productCode, { product, generic: entry!.generic, sameDrug: entry!.sameDrug });

const photos = new Map<string, { parts: Set<string>; files: string[] }>();
for (const line of readFileSync("research/data/directory_consumer_grade_images.txt", "latin1").split(/\r?\n/)) {
  const [ndc, part, file, type] = line.split("|");
  if (type !== "C3PI_Test" || !file?.toLowerCase().endsWith(".jpg")) continue;
  const at = photos.get(ndc) ?? { parts: new Set<string>(), files: [] };
  at.parts.add(part); at.files.push(file); photos.set(ndc, at);
}
/** A capsule of 6 mm doesn't exist: that record is not clear. */
const clear = (p: Product): boolean => !(shapeFromCode(p.shapeCode) === "capsule" && p.sizeMm! < 10) && Boolean(p.imprintRaw?.trim() && p.shapeCode && p.colorCodes?.length && p.sizeMm && p.sizeMm >= 5 && p.sizeMm <= 23);
const pool: Entry[] = [];
for (const [ndc, { parts, files }] of [...photos].sort(([a], [b]) => (a < b ? -1 : 1))) {
  const record = records.get(ndc.slice(0, 9));
  if (!record || checked[ndc] || parts.size !== 1 || !clear(record.product)) continue;
  const { product, generic } = record, twin = (o: Pill): boolean => o.productCode === product.productCode || (o.generic === generic && samePrint(o.imprint, product.imprintRaw));
  if (seen.some(twin) || pool.some((e) => twin({ ndc: e.ndc, productCode: e.product.productCode, generic: e.generic, imprint: e.product.imprintRaw }))) continue;
  pool.push({ ndc, ...record, files: files.sort() });
}

/** Medicines that were in no earlier pour come first (there turned out to be none: every record here is another maker's version). */
const poured = new Set(earlier.map((o) => o.generic)), drawn = shuffled(pool, SEED), order = [...drawn.filter((e) => !poured.has(e.generic)), ...drawn.filter((e) => poured.has(e.generic))];
const trulyWrong = (label: Entry, pill: Entry): boolean => label.generic !== pill.generic && ![label.product, ...label.sameDrug].some((p) => samePrint(p.imprintRaw, pill.product.imprintRaw));
const colorsOf = (p: Product): string => [...p.colorCodes].sort().join(), shapeOf = (p: Product) => shapeFromCode(p.shapeCode);
const lookAlike = (a: Entry, b: Entry): boolean => trulyWrong(a, b) && colorsOf(a.product) === colorsOf(b.product) && ["exact", "close"].includes(compareShapes(shapeOf(a.product), shapeOf(b.product))) && Math.abs(a.product.sizeMm! - b.product.sizeMm!) <= SIZE_ALIKE_MM;
const looksDifferent = (a: Entry, b: Entry): boolean => trulyWrong(a, b) && (compareFdaColors(a.product, colorsFromCodes(b.product.colorCodes)) === "different" || compareShapes(shapeOf(a.product), shapeOf(b.product)) === "different");
const used = new Set<string>(), medicines = new Set<string>();
const free = (): Entry[] => order.filter((e) => !used.has(e.ndc) && !medicines.has(e.generic));
const take = (...entries: Entry[]): void => { for (const e of entries) { used.add(e.ndc); medicines.add(e.generic); } };
function pair(kind: "alike" | "different", fits: (a: Entry, b: Entry) => boolean): { kind: string; label: Entry; wrong?: Entry } {
  for (const label of free()) { const wrong = free().find((b) => b !== label && fits(label, b)); if (wrong) { take(label, wrong); return { kind, label, wrong }; } }
  throw new Error(`Not enough products for the ${kind} pours`);
}
const many = <T,>(count: number, make: () => T): T[] => Array.from({ length: count }, make);
const plans = shuffled([...many(ALIKE, () => pair("alike", lookAlike)), ...many(DIFFERENT, () => pair("different", looksDifferent)), ...many(NONE, () => { const [label] = free(); take(label); return { kind: "none", label, wrong: undefined }; })], SEED);
const slim = ({ ndc, generic, product: p, files }: Entry) => ({ ndc, productCode: p.productCode, generic, title: p.title, imprint: p.imprintRaw, colorCodes: p.colorCodes, colorText: p.colorText, shape: shapeOf(p), sizeMm: p.sizeMm, setid: p.setId, maker: p.labeler, medicineInEarlierPour: poured.has(generic), files });
saveJson("research/pour-6/products.json", { seed: SEED, status: "candidates: no photo opened yet", usable: pool.length, used: used.size, pours: plans.map((p, i) => ({ id: `p${FIRST + i}`, kind: p.kind, label: slim(p.label), ...(p.wrong ? { wrong: slim(p.wrong) } : {}) })), spares: order.filter((e) => !used.has(e.ndc)).slice(0, 40).map(slim) });
console.log("usable", pool.length, "used", used.size, "| medicines also in an earlier pour:", order.filter((e) => used.has(e.ndc) && poured.has(e.generic)).length);
for (const [i, p] of plans.entries()) for (const [role, e] of [["label", p.label], ["wrong", p.wrong]] as const) if (e) console.log(`| p${FIRST + i} | ${p.kind} | ${role} | ${e.ndc} | ${e.product.title} | ${e.product.imprintRaw} | ${e.product.colorText} ${shapeOf(e.product)} ${e.product.sizeMm} mm | ${e.product.labeler} |`);
