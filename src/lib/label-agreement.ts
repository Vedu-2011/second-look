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
const NO_STRENGTH = "We couldn't read the strength on your label clearly enough to go by it. Take a clearer photo of the label, or ask your pharmacist.";
const NO_FORM = "We couldn't tell from your label what the medicine comes as. Take a clearer photo of the label, or ask your pharmacist.";
const UNCLEAR = "We couldn't make sense of everything on your label. Take a clearer photo of only this label, or ask your pharmacist.";
const OTHER_STRENGTH = "We couldn't find a record for the exact strength on your label. Check the strength, take a clearer photo of the label, or ask your pharmacist.";

const OTHER_NAME = "We couldn't find a record for the exact medicine name on your label. Take a clearer photo of the label, or ask your pharmacist.";

/** Words on a label that say nothing about which medicine it is. */
const FILLER: ReadonlySet<string> = new Set("tablet tablets tab tabs caplet caplets capsule capsules cap caps softgel softgels oral film coated generic for usp mg mcg g ml and release acting".split(" "));
/** The slow kind of a medicine, the kind that opens late, and the kinds to chew or melt are other products than the plain kind. */
const KINDS = [
  { onLabel: new Set(["er", "xr", "xl", "sr", "sa", "cr", "la", "cd", "xt", "extended", "sustained", "controlled", "prolonged", "modified", "long"]), inRecord: /extended release|\b\d+ HR\b/i },
  { onLabel: new Set(["dr", "ec", "delayed", "enteric"]), inRecord: /delayed release|enteric/i },
  { onLabel: new Set(["chewable", "chewables", "chew"]), inRecord: /chewable/i },
  { onLabel: new Set(["odt", "disintegrating"]), inRecord: /disintegrating/i },
  { onLabel: new Set(["sl", "sublingual"]), inRecord: /sublingual/i },
  { onLabel: new Set(["buccal"]), inRecord: /buccal/i },
  { onLabel: new Set(["effervescent"]), inRecord: /effervescent/i },
] as const;
/** What it comes as. A softgel is a capsule and a caplet is a tablet in the records too. */
const LIQUID = /\b(?:solution|suspension|syrup|elixir|liquid|drops|injection|cream|ointment)\b/i;
const FORMS: readonly RegExp[] = [/\b(?:tab(?:let)?s?|caplets?)\b/i, /\b(?:cap(?:sule)?s?|softgels?)\b/i, LIQUID];
/** Labels cut long names short ("ACETAMIN"). Fewer letters than this could be the start of many medicines. */
const MIN_CUT_SHORT = 4;
/** Units we can compare: how many milligrams (or units, or mEq) one of them is. */
const UNITS: Readonly<Record<string, readonly [kind: string, factor: number]>> = {
  mg: ["mg", 1], g: ["mg", 1000], gm: ["mg", 1000], mcg: ["mg", 0.001], ug: ["mg", 0.001], unit: ["unit", 1], unt: ["unit", 1], iu: ["unit", 1], meq: ["meq", 1],
};
const AMOUNT = /(\d+(?:\.\d+)?|\.\d+)\s*(?:(mg|mcg|ug|gm|g|ml|hr|hour|unit|unt|iu|meq|%)s?)?(?![a-z\d])/gi;
/** "500 24HR" is 500 mg for 24 hours: the hours are no unit for the number before them. */
const HOURS = /^(?:hr|hour)$/i;
const DIGITS_KEPT = 9;
/** A number in a unit we can't compare, or half of something, is not a strength we know. */
const UNKNOWN_AMOUNT = /\d\s*(?:ng|u|m?mol|kg|oz|gr|grains?|drops?)\b|\bhalf\b/i;
/** "250 mg/5 mL" is how much is in a spoonful, so it is never a tablet's strength. */
const PER_SPOON = /\d\s*(?:ml|millilit(?:er|re)s?)\b/i;
const HAS_AMOUNT = /\d|\b(?:mg|mcg|g|gm|units?|iu|meq)\b/i;
/** Wide letters, the micro sign and units in full, all written the short way. */
const plain = (text: string): string => text.normalize("NFKC").replace(/\u03bcg/gi, "mcg").replace(/\bmilligrams?\b/gi, "mg").replace(/\bmicrograms?\b/gi, "mcg").replace(/\bgrams?\b/gi, "g");

/** Letters of every alphabet count, so a name in another one is a name we don't know, not an empty one. */
const wordsOf = (text: string): string[] => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\bhcl\b/g, "hydrochloride").split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** "5-325 mg" is 5 mg and 325 mg: a number without a unit has the next one's. Hours and mL are not amounts we can compare. */
function amountsIn(text: string, bareIsMilligrams = false): string[] {
  const found = [...text.replace(/(\d),(?=\d{3}\b)/g, "$1").matchAll(AMOUNT)];
  const unitAt = (i: number): string | undefined => (found[i][2] ?? found.slice(i).find((m) => m[2] && !HOURS.test(m[2]))?.[2])?.toLowerCase() ?? (bareIsMilligrams ? "mg" : undefined);
  return found.flatMap((m, i) => { const unit = UNITS[unitAt(i) ?? ""]; return unit ? [`${Number((Number(m[1]) * unit[1]).toPrecision(DIGITS_KEPT))} ${unit[0]}`] : []; });
}

type Medicine = { ingredients: string[][]; amounts: string[] };
/** "Hydrochlorothiazide 12.5 mg / lisinopril 20 mg" → its two names and its two strengths. */
function medicineOf(title: string): Medicine {
  const ingredients = title.split(" / ").map((part) => wordsOf(part.replace(/^(?:modified\s+)?(?:\d+\s*HR\s+)?/i, "").replace(AMOUNT, " ")));
  return { ingredients: ingredients.filter((words) => words.length), amounts: amountsIn(title) };
}

type OnLabel = { words: string[]; amounts: string[]; kinds: string[]; forms: RegExp[]; liquid: boolean; strengthLost: boolean };
/** Everything the label says counts, also what was hard to read: a smudged "500 mg" is no reason to believe in 1000. */
function readFrom(label: LabelReading): OnLabel {
  const [drugName, strength, form] = [label.drugName, label.strength, label.form].map((text) => plain(text ?? ""));
  const inStrength = amountsIn(strength, true), all = wordsOf(drugName.replace(AMOUNT, " ")), known = KINDS.flatMap(({ onLabel }) => [...onLabel]);
  return {
    words: all.filter((w) => !FILLER.has(w) && !/^\d+$/.test(w) && !known.includes(w)),
    amounts: [...inStrength, ...amountsIn(drugName, true), ...amountsIn(form)],
    kinds: [...all, ...wordsOf(form), ...wordsOf(strength)].filter((w) => known.includes(w)),
    forms: FORMS.filter((one) => one.test(`${drugName} ${form}`)),
    liquid: PER_SPOON.test(strength),
    strengthLost: UNKNOWN_AMOUNT.test(strength) || (HAS_AMOUNT.test(strength) && !inStrength.length),
  };
}

const isShortFor = (word: string, whole: string): boolean => word === whole || (word.length >= MIN_CUT_SHORT && whole.startsWith(word));

/** Every word on the label belongs to this medicine or a brand of it, and no ingredient is left out. */
function sameInWords(words: readonly string[], medicine: Medicine, brands: readonly string[][]): boolean {
  const known = [...medicine.ingredients, ...brands].flat();
  const wholeBrand = brands.some((brand) => brand.length > 0 && brand.every((b) => words.includes(b)));
  const allNamed = medicine.ingredients.every(([first]) => words.some((w) => isShortFor(w, first)));
  return words.every((w) => known.some((k) => isShortFor(w, k))) && (wholeBrand || allNamed);
}

/** The salt a medicine is made with ("hydrochloride") says nothing about which medicine it is. */
const SALTS: ReadonlySet<string> = new Set(("hydrochloride dihydrochloride hydrobromide sodium disodium potassium calcium magnesium sulfate succinate tartrate bitartrate maleate besylate mesylate tosylate phosphate acetate "
  + "citrate fumarate hemifumarate hyclate nitrate mononitrate dinitrate bromide chloride pamoate gluconate lactate monohydrate dihydrate trihydrate anhydrous hydrate medoxomil axetil").split(" "));
/** Unless the salt is the medicine itself ("potassium chloride"). */
const withoutSalts = (words: readonly string[]): string[] => { const core = words.filter((w) => !SALTS.has(w)); return core.length ? core : [...words]; };
/**
 * Does a name from the reader's memory mean this medicine: every ingredient, no other word, and no other strength or kind?
 * One word in common is not enough ("hydrochlorothiazide" is not "lisinopril / hydrochlorothiazide"). No name at all says nothing.
 */
export function namesMedicine(guess: { drugName?: string; strength?: string | null } | null | undefined, product: Pick<Product, "title" | "brand">, labelName: string | null | undefined): boolean {
  const read = readFrom({ drugName: guess?.drugName, strength: guess?.strength ?? undefined }), said = withoutSalts(read.words);
  if (!read.words.length && !read.amounts.length) return true;
  const medicine = medicineOf(product.title ?? ""), brand = wordsOf(product.brand ?? ""), onLabel = withoutSalts(readFrom({ drugName: labelName ?? "" }).words);
  if ((medicine.amounts.length > 0 && !sameAmounts(read, medicine)) || !sameKind(read, `${product.title} ${product.brand ?? ""} ${labelName ?? ""}`)) return false;
  if (!read.words.length) return true;
  const recorded = { ...medicine, ingredients: medicine.ingredients.map(withoutSalts) };
  return sameInWords(said, recorded, [brand]) || (onLabel.length > 0 && onLabel.every((w) => said.includes(w)) && said.every((w) => onLabel.includes(w)));
}

const names = ({ ingredients }: Medicine): string => ingredients.map((words) => words.join(" ")).sort().join("|");
/** For short names ("HCTZ", "VK"): what RxNorm says the label's own words mean, compared with the NDC's medicine. */
function sameLookedUp({ amounts }: OnLabel, medicine: Medicine, found: DrugConcept | null): boolean {
  if (!found) return false;
  const other = medicineOf(describeConcept(found.name).title ?? "");
  if (names(other) !== names(medicine)) return false;
  return !amounts.length || (other.amounts.length === medicine.amounts.length && other.amounts.every((a) => medicine.amounts.includes(a)));
}
/** No strength or kind on the label is another one than the record's. */
const sameAmounts = ({ amounts, strengthLost }: OnLabel, medicine: Medicine): boolean => !strengthLost && amounts.every((a) => medicine.amounts.includes(a));
const sameKind = ({ kinds }: OnLabel, record: string): boolean => KINDS.every(({ onLabel, inRecord }) => !kinds.some((w) => onLabel.has(w)) || inRecord.test(record));
/** A capsule on the label is no tablet in the record. Nothing to compare when either one names no form; a label that names two doesn't agree with itself. */
function sameForm({ forms, liquid }: OnLabel, record: string): boolean {
  const recorded = FORMS.filter((one) => one.test(record));
  if (forms.length > 1) return false;
  if (liquid && recorded.length === 1 && recorded[0] !== LIQUID) return false;
  return forms.length !== 1 || recorded.length !== 1 || forms[0] === recorded[0];
}

const brandsOf = (product: Product | null, group: DrugGroup | null): string[][] => [product?.brand, ...(group?.members ?? []).map((m) => describeConcept(m.name).brand)].flatMap((b) => (b ? [wordsOf(b)] : []));
/** The label's name is this medicine, a brand of it, or a short name that RxNorm knows for it. */
async function sameName(label: LabelReading, read: OnLabel, medicine: Medicine, brands: readonly string[][]): Promise<boolean> {
  if (!read.words.length || sameInWords(read.words, medicine, brands)) return true;
  const term = drugTerm(label), found = term ? await approximateTerm(term).catch(() => null) : null;
  return sameLookedUp(read, medicine, found);
}
/** Without an NDC the record was looked up by the label's words, and the lookup answers with the nearest name and strength it knows. */
async function doubtWithoutNdc(label: LabelReading, group: DrugGroup | null): Promise<string | null> {
  if (!group) return null;
  const read = readFrom(label), medicine = medicineOf(describeConcept(group.generic.name).title ?? "");
  if (!read.words.length || !(await sameName(label, read, medicine, brandsOf(null, group)))) return OTHER_NAME;
  if (medicine.amounts.length && !read.amounts.length) return NO_STRENGTH;
  if (!sameForm(read, group.generic.name)) return NO_FORM;
  if (read.strengthLost || (label.strength && (label.confidence?.strength ?? 1) < CONFIDENT)) return NO_STRENGTH;
  if (read.forms.length > 1) return NO_FORM;
  return sameAmounts(read, medicine) && sameKind(read, group.generic.name) ? null : OTHER_STRENGTH;
}

const PLAIN_FORM: ReadonlySet<string> = new Set([...FILLER, ..."pill pills dose doses dosage form unit units solid by mouth".split(" ")]);
/** "Suppository" is a form we have no word for, so there is nothing to compare it with. No form on the label is fine. */
const unknownForm = (label: LabelReading): boolean => {
  const form = plain(label.form ?? ""), kinds = KINDS.flatMap(({ onLabel }) => [...onLabel]);
  return !FORMS.some((one) => one.test(form)) && wordsOf(form.replace(AMOUNT, " ")).some((w) => !PLAIN_FORM.has(w) && !kinds.includes(w));
};
/** The strength on the label was not read, or hardly. Then only the NDC says which strength is right, and nothing checks the NDC. */
const strengthUnread = (label: LabelReading): boolean => Boolean(label.confidence) && !amountsIn(plain(label.drugName ?? "")).length && (!readFrom(label).amounts.length || (label.confidence?.strength ?? 0) < CONFIDENT);

/** Does the NDC's product have the name, strength, kind and form that the label says? */
async function sameMedicine(label: LabelReading, product: Product, group: DrugGroup | null): Promise<boolean> {
  if (!product.title) return true;
  const read = readFrom(label), medicine = medicineOf(product.title), record = group?.generic.name ?? "";
  if (!sameAmounts(read, medicine) || !sameKind(read, `${product.title} ${record}`) || !sameForm(read, record)) return false;
  return sameName(label, read, medicine, brandsOf(product, group));
}

/** Why the label can't be trusted to say which pill is right, or null when what it says agrees. An NDC that was hardly read is never trusted. */
export async function labelDoubt(label: LabelReading, product: Product | null, group: DrugGroup | null): Promise<string | null> {
  if (label.unclear) return UNCLEAR;
  if (unknownForm(label)) return NO_FORM;
  if (!product) return doubtWithoutNdc(label, group);
  if (!(await sameMedicine(label, product, group))) return DISAGREE;
  return (label.confidence?.ndc ?? 1) < CONFIDENT ? UNREAD : strengthUnread(label) ? NO_STRENGTH : null;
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
