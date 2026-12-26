// Pour test 5, step 1: which pills go in the 20 new pours. Same rules as 1-pick-products.mts, only from products that are in no
// earlier pour. It uses what step 1 already looked up (its saved state is only read), so it needs no network and no AI.
// Rule in words: research/pour-5/PROTOCOL.md. Usage: tsx 20-pick-fresh-5.mts
import type { Product } from "../../src/lib/fda/types";
import { compareFdaColors, colorsFromCodes } from "../../src/lib/match/color";
import { compareImprint } from "../../src/lib/match/imprint";
import { compareShapes, shapeFromCode, type normalizeShape } from "../../src/lib/match/shape";
import { shuffled } from "../../src/lib/research";
import { readJson, saveJson } from "./common";

const SEED = 20261228, FIRST = 161, BLOCKS = Number(process.argv[2] ?? 2), ALIKE = 3, DIFFERENT = 3, NONE = 4, SIZE_ALIKE_MM = 3;
type Entry = { ndc: string; product: Product; generic: string; sameDrug: Product[]; photos: string[] };
type State = { checked: Record<string, { skip: string } | { entry: Entry }> };
type OldPour = { label: { ndc: string; productCode: string; generic: string; imprint: string }; wrong?: OldPour["label"] };
type Plan = { kind: "alike" | "different" | "none"; label: Entry; wrong?: Entry };

const PHOTOS = "https://data.lhncbc.nlm.nih.gov/public/Pills/";
const photoUrl = (file: string): string => PHOTOS + file.split("/").map(encodeURIComponent).join("/");
const shapeOf = (p: Product): ReturnType<typeof normalizeShape> => shapeFromCode(p.shapeCode);
const samePrint = (a: string, b: string): boolean => compareImprint(a, b).result === "exact" || compareImprint(b, a).result === "exact";

const OLD_LISTS = ["research/pour/products.json", "research/pour-3/products.json", "research/pour-4/products.json"];
const old = OLD_LISTS.flatMap((file) => readJson<{ pours: OldPour[] }>(file).pours).flatMap((p) => [p.label, ...(p.wrong ? [p.wrong] : [])]);
const usedBefore = (e: Entry): boolean => old.some((o) => o.ndc === e.ndc || o.productCode === e.product.productCode || (o.generic === e.generic && samePrint(o.imprint, e.product.imprintRaw)));
const checked = readJson<State>("research/data/pour/pick-state.json").checked;
const pool = shuffled(Object.keys(checked).sort(), SEED).reduce<Entry[]>((kept, ndc) => {
  const c = checked[ndc];
  if (!("entry" in c) || usedBefore(c.entry)) return kept;
  const twin = kept.some((e) => e.product.productCode === c.entry.product.productCode || (e.generic === c.entry.generic && samePrint(e.product.imprintRaw, c.entry.product.imprintRaw)));
  return twin ? kept : [...kept, c.entry];
}, []);

/** A wrong pill must really be wrong: another medicine, and its print is on no version of the label's medicine. */
const trulyWrong = (label: Entry, pill: Entry): boolean => label.generic !== pill.generic && ![label.product, ...label.sameDrug].some((p) => samePrint(p.imprintRaw, pill.product.imprintRaw));
const colorsOf = (p: Product): string => [...p.colorCodes].sort().join();
const lookAlike = (a: Entry, b: Entry): boolean => trulyWrong(a, b) && colorsOf(a.product) === colorsOf(b.product) && ["exact", "close"].includes(compareShapes(shapeOf(a.product), shapeOf(b.product))) && Math.abs(a.product.sizeMm! - b.product.sizeMm!) <= SIZE_ALIKE_MM;
const looksDifferent = (a: Entry, b: Entry): boolean => trulyWrong(a, b) && (compareFdaColors(a.product, colorsFromCodes(b.product.colorCodes)) === "different" || compareShapes(shapeOf(a.product), shapeOf(b.product)) === "different");

const used = new Set<string>();
const free = (): Entry[] => pool.filter((e) => !used.has(e.ndc));
/** The first free label, in the drawn order, that has a partner, and the first partner that fits. */
function pair(kind: "alike" | "different", fits: (a: Entry, b: Entry) => boolean): Plan {
  for (const label of free()) {
    const wrong = free().find((b) => b !== label && fits(label, b));
    if (!wrong) continue;
    used.add(label.ndc).add(wrong.ndc);
    return { kind, label, wrong };
  }
  throw new Error(`Not enough products for the ${kind} pours`);
}
function clean(): Plan {
  const [label] = free();
  if (!label) throw new Error("Not enough products for the clean pours");
  used.add(label.ndc);
  return { kind: "none", label };
}
const many = (count: number, make: () => Plan): Plan[] => Array.from({ length: count }, make);
const alike = many(BLOCKS * ALIKE, () => pair("alike", lookAlike)), different = many(BLOCKS * DIFFERENT, () => pair("different", looksDifferent)), none = many(BLOCKS * NONE, clean);
const part = (plans: readonly Plan[], size: number, b: number): Plan[] => plans.slice(b * size, (b + 1) * size);
// Every ten pours hold 3 look-alike, 3 different and 4 clean ones, so stopping at any ten keeps the split.
const plans = Array.from({ length: BLOCKS }, (_, b) => shuffled([...part(alike, ALIKE, b), ...part(different, DIFFERENT, b), ...part(none, NONE, b)], SEED + b)).flat();
const slim = ({ ndc, product, generic, photos }: Entry): object => ({ ndc, generic, title: product.title, imprint: product.imprintRaw, colorCodes: product.colorCodes, colorText: product.colorText, shape: shapeOf(product), sizeMm: product.sizeMm, productCode: product.productCode, photos: photos.map(photoUrl) });
saveJson("research/pour-5/products.json", { seed: SEED, usable: pool.length, used: used.size, pours: plans.map((p, i) => ({ id: `p${FIRST + i}`, kind: p.kind, label: slim(p.label), ...(p.wrong ? { wrong: slim(p.wrong) } : {}) })) });
const medicines = new Set(old.map((o) => o.generic));
console.log("usable", pool.length, "used", used.size, "| medicines also in an earlier pour, from another maker:", pool.filter((e) => used.has(e.ndc) && medicines.has(e.generic)).length);
