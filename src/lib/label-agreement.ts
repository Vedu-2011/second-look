// A label names its medicine twice: in words, and with its NDC number. The check uses the NDC, so a number that was
// misread (or belongs to another bottle) would quietly change which pill is "right". Here the two are compared. When they
// don't name the same medicine and strength, nothing in the bottle can match. This can only ever take a match away.
import type { BottleDecision } from "./bottle/types";
import { CONFIDENT } from "./bottle/label-merge";
import type { CheckResult } from "./check-service";
import { describeConcept } from "./fda/concept";
import { approximateTerm, drugTerm, type DrugGroup } from "./fda/rxnav";
import type { DrugConcept, Product } from "./fda/types";
import { isPositive, withoutMatch } from "./no-match";
import type { LabelReading } from "./verdict-engine";

const DISAGREE = "The medicine name on your label and its NDC number don't agree, so we can't be sure which pill should be in the bottle. Take a clearer photo of the label, or ask your pharmacist.";
const UNREAD = "We couldn't read the NDC number on your label clearly enough to go by it. Take a clearer photo of the label, or ask your pharmacist.";

/** Words on a label that say nothing about which medicine it is. */
const FILLER: ReadonlySet<string> = new Set("tablet tablets tab tabs capsule capsules cap caps oral film coated generic for usp dr ec mg mcg g ml and".split(" "));
/** The slow kind of a medicine is another product than the plain kind. */
const SLOW_WORD: ReadonlySet<string> = new Set(["er", "xr", "xl", "sr", "cr", "la", "cd", "xt"]);
const SLOW_NAME = /extended release|\b\d+ HR\b/i;
/** Labels cut long names short ("ACETAMIN"). Fewer letters than this could be the start of many medicines. */
const MIN_CUT_SHORT = 4;
const IN_MILLIGRAMS: Readonly<Record<string, number>> = { mg: 1, g: 1000, gm: 1000, mcg: 0.001, ug: 0.001 };
const AMOUNT = /(\d+(?:\.\d+)?|\.\d+)\s*(mg|mcg|ug|gm|g|ml|hr|hours?|units?|unt|iu|%)?(?![a-z\d])/gi;
const SAME_AMOUNT = 1e-6;

const wordsOf = (text: string): string[] => text.toLowerCase().replace(/\bhcl\b/g, "hydrochloride").split(/[^a-z0-9]+/).filter(Boolean);

/** "5-325 mg" is 5 mg and 325 mg: a number without a unit has the next one's. Hours, mL and units are not amounts we can compare. */
function milligramsIn(text: string, bareIsMilligrams = false): number[] {
  const found = [...text.replace(/(\d),(?=\d{3}\b)/g, "$1").matchAll(AMOUNT)];
  const unitAt = (i: number): string | undefined => found.slice(i).find((m) => m[2])?.[2].toLowerCase() ?? (bareIsMilligrams ? "mg" : undefined);
  return found.flatMap((m, i) => { const factor = IN_MILLIGRAMS[unitAt(i) ?? ""]; return factor ? [Number(m[1]) * factor] : []; });
}
const hasAmount = (amounts: readonly number[], mg: number): boolean => amounts.some((a) => Math.abs(a - mg) < SAME_AMOUNT);

type Medicine = { ingredients: string[][]; amounts: number[] };
/** "Hydrochlorothiazide 12.5 mg / lisinopril 20 mg" → its two names and its two strengths. */
function medicineOf(title: string): Medicine {
  const ingredients = title.split(" / ").map((part) => wordsOf(part.replace(/^(?:modified\s+)?(?:\d+\s*HR\s+)?/i, "").replace(AMOUNT, " ")));
  return { ingredients: ingredients.filter((words) => words.length), amounts: milligramsIn(title) };
}

type OnLabel = { words: string[]; amounts: number[] };
function readFrom(label: LabelReading): OnLabel {
  const strength = (label.confidence?.strength ?? 1) >= CONFIDENT ? (label.strength ?? "") : "", name = label.drugName ?? "";
  const amounts = [...milligramsIn(strength, true), ...milligramsIn(name)];
  return { words: wordsOf(name.replace(AMOUNT, " ")).filter((w) => !FILLER.has(w) && !/^\d+$/.test(w)), amounts };
}

const isShortFor = (word: string, whole: string): boolean => word === whole || (word.length >= MIN_CUT_SHORT && whole.startsWith(word));

/** Every word on the label belongs to this medicine or a brand of it, no ingredient is left out, and no strength is another. */
function sameInWords({ words, amounts }: OnLabel, medicine: Medicine, brands: readonly string[][], slow: boolean): boolean {
  const known = [...medicine.ingredients, ...brands].flat();
  const explained = words.every((w) => known.some((k) => isShortFor(w, k)) || (slow && SLOW_WORD.has(w)));
  const wholeBrand = brands.some((brand) => brand.length > 0 && brand.every((b) => words.includes(b)));
  const allNamed = medicine.ingredients.every(([first]) => words.some((w) => isShortFor(w, first)));
  return explained && (wholeBrand || allNamed) && amounts.every((mg) => hasAmount(medicine.amounts, mg));
}

const names = ({ ingredients }: Medicine): string => ingredients.map((words) => words.join(" ")).sort().join("|");
/** For short names ("HCTZ", "VK"): what RxNorm says the label's own words mean, compared with the NDC's medicine. */
function sameLookedUp({ words, amounts }: OnLabel, medicine: Medicine, found: DrugConcept | null, slow: boolean): boolean {
  const other = medicineOf(describeConcept(found?.name).title ?? "");
  if (!found || names(other) !== names(medicine)) return false;
  if (words.some((w) => SLOW_WORD.has(w)) && SLOW_NAME.test(found.name) !== slow) return false;
  if (!amounts.length) return true;
  // The lookup answers with the nearest strength it knows, so the label's own number must be there as well.
  return amounts.some((mg) => hasAmount(medicine.amounts, mg)) && other.amounts.length === medicine.amounts.length && other.amounts.every((mg) => hasAmount(medicine.amounts, mg));
}

/** Why the label can't be trusted to say which pill is right, or null when its name and NDC agree (or it has only one of them). */
export async function labelDoubt(label: LabelReading, product: Product | null, group: DrugGroup | null): Promise<string | null> {
  if (!product) return null;
  const read = readFrom(label), nameRead = read.words.length > 0 && (label.confidence?.drugName ?? 1) >= CONFIDENT;
  if (!nameRead) return (label.confidence?.ndc ?? 1) < CONFIDENT ? UNREAD : null;
  if (!product.title) return null;
  const medicine = medicineOf(product.title), brandNames = [product.brand, ...(group?.members ?? []).map((m) => describeConcept(m.name).brand)];
  const slow = SLOW_NAME.test(`${product.title} ${group?.generic.name ?? ""}`);
  if (sameInWords(read, medicine, brandNames.flatMap((b) => (b ? [wordsOf(b)] : [])), slow)) return null;
  const term = drugTerm(label), found = term ? await approximateTerm(term).catch(() => null) : null;
  return sameLookedUp(read, medicine, found, slow) ? null : DISAGREE;
}

/** One pill: no match rests on a label that contradicts itself. A red stays, and says so. */
export function withLabelChecked(result: CheckResult, doubt: string | null | undefined): CheckResult {
  if (!doubt) return result;
  return isPositive(result) ? withoutMatch(result, doubt) : { ...result, reasons: [doubt, ...result.reasons] };
}

const KEPT: ReadonlySet<BottleDecision["verdict"]> = new Set(["MISMATCH", "WARNING"]);
export function withLabelDoubt(decision: BottleDecision, doubt: string | null | undefined): BottleDecision {
  if (!doubt || KEPT.has(decision.verdict)) return decision;
  return { ...decision, verdict: "UNSURE", title: "We can't be sure what your label says.", instruction: doubt, asks: [], next: undefined };
}
