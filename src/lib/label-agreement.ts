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
import { AMOUNT, amountsIn, FILLER, plain, withoutSalts, wordsOf } from "./label-amounts";
import type { LabelReading } from "./verdict-engine";

const DISAGREE = "The medicine name on your label and its NDC number don't agree, so we can't be sure which pill should be in the bottle. Take a clearer photo of the label, or ask your pharmacist.";
const UNNAMED = "We couldn't look up the medicine for the NDC number on your label, so we can't be sure which pill should be in the bottle. Try again in a few minutes, or ask your pharmacist.";
const UNREAD = "We couldn't read the NDC number on your label clearly enough to go by it. Take a clearer photo of the label, or ask your pharmacist.";
const NO_STRENGTH = "We couldn't read the strength on your label clearly enough to go by it. Take a clearer photo of the label, or ask your pharmacist.";
const NO_FORM = "We couldn't tell from your label what the medicine comes as. Take a clearer photo of the label, or ask your pharmacist.";
const UNCLEAR = "We couldn't make sense of everything on your label. Take a clearer photo of only this label, or ask your pharmacist.";
const OTHER_STRENGTH = "We couldn't find a record for the exact strength on your label. Check the strength, take a clearer photo of the label, or ask your pharmacist.";

const SPECIAL_KIND = "The record we found is a special kind of this medicine, like slow-release or chewable, and your label doesn't say that. Take a clearer photo of the label, or ask your pharmacist.";
const OTHER_NAME = "We couldn't find a record for the exact medicine name on your label. Take a clearer photo of the label, or ask your pharmacist.";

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
/** The slow kind comes in tablets for 12 hours (SR) and for 24 hours (XL), and those are two products. */
const HOURS_OF = /\b(\d+)\s*-?\s*(?:hr|hour)s?\b/i;
const hoursOf = (text: string): number | null => { const said = HOURS_OF.exec(text)?.[1]; return said ? Number(said) : /\bsr\b/i.test(text) ? 12 : /\bxl\b/i.test(text) ? 24 : null; };
/** What it comes as. A softgel is a capsule and a caplet is a tablet in the records too. */
const LIQUID = /\b(?:solution|suspension|syrup|elixir|liquid|drops|injection|cream|ointment)\b/i;
const FORMS: readonly RegExp[] = [/\b(?:tab(?:let)?s?|caplets?)\b/i, /\b(?:cap(?:sule)?s?|softgels?)\b/i, LIQUID];
/** Labels cut long names short ("ACETAMIN"). Fewer letters than this could be the start of many medicines. */
const MIN_CUT_SHORT = 4;
/** A number in a unit we can't compare, or half of something, is not a strength we know. */
const UNKNOWN_AMOUNT = /\d\s*(?:ng|u|m?mol|kg|oz|gr|grains?|drops?)\b|\bhalf\b/i;
/** "250 mg/5 mL" is how much is in a spoonful, so it is never a tablet's strength. */
const PER_SPOON = /\d\s*(?:ml|millilit(?:er|re)s?)\b/i;
const HAS_AMOUNT = /\d|\b(?:mg|mcg|g|gm|units?|iu|meq)\b/i;



type Medicine = { ingredients: string[][]; amounts: string[] };
/** "Hydrochlorothiazide 12.5 mg / lisinopril 20 mg" → its two names and its two strengths. */
function medicineOf(title: string): Medicine {
  const ingredients = title.split(" / ").map((part) => wordsOf(part.replace(/^(?:modified\s+)?(?:\d+\s*HR\s+)?/i, "").replace(AMOUNT, " ")));
  return { ingredients: ingredients.filter((words) => words.length), amounts: amountsIn(title) };
}

type OnLabel = { words: string[]; amounts: string[]; kinds: string[]; hours: number | null; forms: RegExp[]; liquid: boolean; strengthLost: boolean };
/** Everything the label says counts, also what was hard to read: a smudged "500 mg" is no reason to believe in 1000. */
function readFrom(label: LabelReading): OnLabel {
  const [drugName, strength, form] = [label.drugName, label.strength, label.form].map((text) => plain(text ?? ""));
  const inStrength = amountsIn(strength, true), all = wordsOf(drugName.replace(AMOUNT, " ")), known = KINDS.flatMap(({ onLabel }) => [...onLabel]);
  return {
    words: all.filter((w) => !FILLER.has(w) && !/^\d+$/.test(w) && !known.includes(w)),
    amounts: [...inStrength, ...amountsIn(drugName, true), ...amountsIn(form)],
    kinds: [...all, ...wordsOf(form), ...wordsOf(strength)].filter((w) => known.includes(w)),
    hours: hoursOf(`${drugName} ${form} ${strength}`),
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
const sameKind = ({ kinds, hours }: OnLabel, record: string): boolean => {
  const recorded = HOURS_OF.exec(record)?.[1];
  return KINDS.every(({ onLabel, inRecord }) => !kinds.some((w) => onLabel.has(w)) || inRecord.test(record)) && (!hours || !recorded || hours === Number(recorded));
};
/** The record is a slow, late, chewable… kind, and the label doesn't say so. Its number would settle that; the label's words alone don't. */
const unsaidKind = ({ kinds, hours }: OnLabel, record: string): boolean => KINDS.some(({ onLabel, inRecord }, slowest) => inRecord.test(record) && !kinds.some((w) => onLabel.has(w)) && !(slowest === 0 && hours));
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
  // The label's strengths are the record's, and all of them: "325 mg" is only half of "10-325".
  if (!sameAmounts(read, medicine) || !medicine.amounts.every((a) => read.amounts.includes(a)) || !sameKind(read, group.generic.name)) return OTHER_STRENGTH;
  return unsaidKind(read, group.generic.name) ? SPECIAL_KIND : null;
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
  const title = product.title ?? "", read = readFrom(label), medicine = medicineOf(title), record = group?.generic.name ?? "";
  if (!sameAmounts(read, medicine) || !sameKind(read, `${title} ${record}`) || !sameForm(read, record)) return false;
  return sameName(label, read, medicine, brandsOf(product, group));
}

/** Why the label can't be trusted to say which pill is right, or null when what it says agrees. An NDC that was hardly read is never trusted. */
export async function labelDoubt(label: LabelReading, product: Product | null, group: DrugGroup | null): Promise<string | null> {
  if (label.unclear) return UNCLEAR;
  if (unknownForm(label)) return NO_FORM;
  if (!product) return doubtWithoutNdc(label, group);
  // No name came back for the number: then nothing checks the number against the label's words.
  if (!product.title?.trim()) return (label.confidence?.ndc ?? 1) < CONFIDENT ? UNREAD : UNNAMED;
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
