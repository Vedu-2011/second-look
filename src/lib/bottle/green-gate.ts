// The only place where a pill or a bottle in a photo is allowed to be called fine. It does not look for a reason to say no: it
// looks for proof, and anything missing, broken or odd means "can't tell" (research/WHY-A-WRONG-GREEN.md). Every other file
// may still take a green away earlier, but none of them can give one that isn't proven here.
import type { AiFlags, AiPhotoReading } from "@/lib/ai/schemas";
import { compareFdaColors, normalizeColor, type ColorWord } from "@/lib/match/color";
import { compareImprint, recordPieces, tokenizeImprint } from "@/lib/match/imprint";
import { compareShapes, normalizeShape, shapeFromCode } from "@/lib/match/shape";
import type { CheckResult } from "@/lib/check-service";
import type { Product } from "@/lib/fda/types";
import { namesMedicine } from "@/lib/label-agreement";
import { isPositive, withoutMatch } from "@/lib/no-match";
import { COLOR_MIN_CONFIDENCE, SHAPE_MIN_CONFIDENCE, type PillReading } from "@/lib/verdict-engine";
import { foreignPrint } from "./ai-flag";
import { isConfirmed } from "./decide-bottle";
import { placeReadings } from "./photo-look";
import type { BottleClump, BottleDecision, BottlePill, EarlierPhoto, Heard } from "./types";

/** What a pill still lacks before it may be called fine. */
export type Missing =
  | "match" | "record" | "settled" | "closeUp" | "otherPrint" | "otherName" | "print" | "color" | "shape" | "otherLook" | "photo" | "answer";
/** What the bottle still lacks, when every pill in it is proven. */
export type BottleMissing = "pills" | "pill" | "touching" | "unnumbered" | "count" | "answers" | "earlier" | "label" | "against";

type Size = { width: number; height: number };
type Asked = { flags: AiFlags | null; look: AiPhotoReading | null };
/** `against`: a look at this pill saw something that isn't the label's medicine. It lacks proof like any other, and no later photo makes up for it. */
export type Proof = { number: number; missing: Missing[]; against?: boolean };

const isShare = (n: unknown): boolean => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1;
const isTexts = (list: unknown): list is string[] => Array.isArray(list) && list.every((t) => typeof t === "string");
/** The look said anything at all about this pill. An empty entry is no look. */
const saysSomething = (r: PillReading): boolean => (r.colors.length > 0 && r.colorConfidence > 0) || (Boolean(normalizeShape(r.shape)) && r.shapeConfidence > 0) || (joined(r.imprintSides) !== "" && r.imprintConfidence > 0);
/** An answer with every field we compare there and in the right form. */
const isFormed = (r: PillReading): boolean =>
  isTexts(r.imprintSides) && isTexts(r.colors) && typeof r.shape === "string" && [r.imprintConfidence, r.colorConfidence, r.shapeConfidence].every(isShare);
/** The same, about one pill that was really seen, and nothing in it that we had to leave out. */
const isWhole = (r: PillReading): boolean => isFormed(r) && r.pillVisible === true && r.multiplePills === false && !r.unclear;

const colorsOf = (r: PillReading): ColorWord[] => r.colors.map(normalizeColor).filter((c): c is ColorWord => Boolean(c));
/** Another color or shape speaks against the pill however unsure the reader was. It takes a sure look to speak for it. */
const colorAgainst = (r: PillReading, product: Product): boolean => compareFdaColors(product, colorsOf(r)) === "different";
const shapeAgainst = (r: PillReading, product: Product): boolean => compareShapes(shapeFromCode(product.shapeCode), normalizeShape(r.shape)) === "different";
const fits = (result: string): boolean => result !== "different" && result !== "unknown";
const colorFits = (r: PillReading, product: Product): boolean => r.colorConfidence >= COLOR_MIN_CONFIDENCE && fits(compareFdaColors(product, colorsOf(r)));
const shapeFits = (r: PillReading, product: Product): boolean => r.shapeConfidence >= SHAPE_MIN_CONFIDENCE && fits(compareShapes(shapeFromCode(product.shapeCode), normalizeShape(r.shape)));

/** A whole print this long outweighs a name from the AI's memory. */
const SAYS_ENOUGH = 4;
const joined = (text: string | readonly string[]): string => tokenizeImprint(text).join("");
/**
 * A print of three characters or fewer is one slip away from many others, so each side must be made of whole pieces of the record:
 * "G 12" and "G" / "12" are, "G1" / "2" isn't.
 */
export function shortPrintWhole(raw: string, sides: readonly string[]): boolean {
  if (joined(raw).length >= SAYS_ENOUGH) return true;
  const spelled = (word: string, left: readonly string[]): string[][] => !word ? [[...left]] : left.flatMap((piece, i) => (word.startsWith(piece) ? spelled(word.slice(piece.length), left.filter((_, k) => k !== i)) : []));
  const words = [...new Set(sides.map((side) => joined([side])).filter(Boolean))];
  const fits = ([first, ...rest]: readonly string[], left: readonly string[]): boolean => first === undefined || spelled(first, left).some((l) => fits(rest, l));
  return fits(words, tokenizeImprint(raw));
}

/** A piece this long with a number in it says which medicine it is. "93" is a whole maker. */
const NAMES_IT = 3;
/** A number this long says it even beside a longer maker's name ("DANDAN;5059"). */
const LONG_NUMBER = 4;
/** The print read is on this record as it is, and it is all of it or the piece that tells this medicine from the maker's others. */
export function printNamesIt(raw: string, sides: readonly string[]): boolean {
  const { result, partial } = compareImprint(raw, sides, false);
  if (result !== "exact" || !shortPrintWhole(raw, sides)) return false;
  if (!partial) return true;
  const pieces = recordPieces(raw), longest = Math.max(...pieces.map((t) => t.length)), number = Math.max(0, ...pieces.filter((t) => /^\d+$/.test(t)).map((t) => t.length));
  return tokenizeImprint([...sides]).some((t) => (t.length >= NAMES_IT && t.length === longest && /\d/.test(t)) || (/^\d+$/.test(t) && t.length >= LONG_NUMBER && t.length === number));
}

/**
 * The reader itself took this pill for another medicine: its name, strength or kind isn't the one on the record we matched or the label.
 * That name is only the AI's memory, so it can't argue with a whole print the FDA has on this record: on the saved pours
 * it did so 14 times, always about a right pill (PLIVA 324 is bethanechol; it said trazodone). With part of a print it counts,
 * and with a print of three characters or fewer too: "G 12" says less about one medicine than "PLIVA 324".
 */
export function namesAnother(r: PillReading, product: Product, labelName: string | null | undefined): boolean {
  if (!r.guess || namesMedicine(r.guess, product, labelName)) return false;
  const print = compareImprint(product.imprintRaw ?? "", isTexts(r.imprintSides) ? r.imprintSides : [], false);
  return print.result !== "exact" || print.partial || joined(r.imprintSides).length < SAYS_ENOUGH;
}

/**
 * This answer fits none of these records: it names another medicine, it saw another color or shape, however unsure it was, or it
 * says something we can't take in, so nobody knows that it isn't a word against the pill.
 * The one rule for every close-up and every look at the whole photo. What it hits is remembered for the bottle, also when that
 * pill was never matched, because a later clean photo may show another pill. False when there is no record to compare with.
 */
export const speaksAgainstAll = (r: PillReading, products: readonly Product[], labelName: string | null | undefined): boolean =>
  products.length > 0 && (Boolean(r.odd) || (products.some(against(r, labelName)) && !products.some((p) => !against(r, labelName)(p) && looksLike(r, p))));
const against = (r: PillReading, labelName: string | null | undefined) => (p: Product): boolean => namesAnother(r, p, labelName) || colorAgainst(r, p) || shapeAgainst(r, p);
/** The record has the color or the shape that was seen. One with neither on file fits everything, so it can't speak for the pill. */
const looksLike = (r: PillReading, p: Product): boolean => fits(compareFdaColors(p, colorsOf(r))) || fits(compareShapes(shapeFromCode(p.shapeCode), normalizeShape(r.shape)));

type PhotoEntry = AiPhotoReading["pills"][number];
type Answer = AiFlags["pills"][number];
/** Everything this pill lacks. An empty list is the only thing that lets it be called fine. */
export function missingFor(pill: BottlePill, look: PhotoEntry | undefined, answer: Answer | undefined): Missing[] {
  const { result, heard } = pill, product = result.matchedProduct, raw = product?.imprintRaw;
  if (!isPositive(result) || !isConfirmed(pill)) return ["match"];
  if (!product || !raw) return ["record"];
  if (!isWhole(result.pill)) return ["closeUp"];
  const own = [raw], closeUps = heard?.readings ?? [], seen = look ? { ...look, pillVisible: true } as PillReading : null, inPhoto = seen && isFormed(seen) ? seen : null, looks = [...closeUps.filter(isFormed), ...(inPhoto ? [inPhoto] : [])];
  const lacks: Record<Missing, boolean> = {
    match: false, record: false,
    settled: Boolean(pill.halves || result.pill.viewCount || pill.carried || pill.consensus || pill.odd || pill.appearanceWarning || pill.softened || pill.openPrint || pill.aiFlag || pill.fromPile || pill.faceDown || pill.doubleRead?.failed || result.pill.viewConflict),
    closeUp: !closeUps.length || heard?.failed !== 0 || !closeUps.every(isWhole),
    otherPrint: looks.some((r) => foreignPrint(r.imprintSides, own)),
    otherName: closeUps.some((r) => namesAnother(r, product, result.label.drugName)),
    print: !printNamesIt(raw, result.pill.imprintSides),
    color: !colorFits(result.pill, product),
    shape: !shapeFits(result.pill, product),
    otherLook: looks.some((r) => colorAgainst(r, product) || shapeAgainst(r, product)),
    photo: !inPhoto || Boolean(inPhoto.unclear) || !saysSomething(inPhoto),
    answer: answer?.answer !== "matches" || Boolean(answer.unclear) || foreignPrint([answer.print], own),
  };
  return (Object.keys(lacks) as Missing[]).filter((key) => lacks[key]);
}

const AGAINST_IT: ReadonlySet<Missing> = new Set(["otherPrint", "otherName", "otherLook"]);
/** Something one look said about a matched pill that no later photo can unsay. For the others stopped.ts listens to every answer. */
function speaksAgainst({ result }: BottlePill, missing: readonly Missing[], answer: Answer | undefined): boolean {
  const raw = (result.matchedProduct ?? result.expected)?.imprintRaw;
  return missing.some((m) => AGAINST_IT.has(m)) || (missing[0] !== "match" && Boolean(raw) && Boolean(answer) && foreignPrint([answer!.print], [raw!]));
}

const WHY: Record<Exclude<Missing, "match">, string> = {
  record: "The FDA record for this medicine has no print we can compare with, so we can't be sure of it.",
  settled: "Not everything we saw on this pill agrees, so we can't be sure of it.",
  closeUp: "We couldn't read every close-up of this pill, so we can't be sure of it.",
  otherPrint: "One look at this pill read a print that isn't on your medicine's FDA record, so we can't be sure of it.",
  otherName: "One look at this pill took it for another medicine, so we can't be sure of it.",
  print: "We read only part of the print, and that part is on other medicines too. Turn the pill over to see the other side.",
  color: "We couldn't see the color well enough to be sure of this pill.",
  shape: "We couldn't see the shape well enough to be sure of this pill.",
  otherLook: "One look at this pill saw another color or shape than the FDA record says, so we can't be sure of it.",
  photo: "We couldn't find this pill again when we looked at the whole photo, so we can't be sure of it.",
  answer: "The AI's second check of the whole photo didn't say this pill matches, so we can't be sure of it.",
};

/** Each pill keeps its match only with full proof. The notes the proof was made from stay out of the result. */
export function provePills(pills: readonly BottlePill[], { flags, look }: Asked, image: Size): { pills: BottlePill[]; proofs: Proof[] } {
  const boxes = pills.map((p) => p.box), inLook = placeReadings(look, boxes, image), inFlags = placeReadings(flags, boxes, image);
  const proofs = pills.map((p, i): Proof => {
    const answer = flags?.pills[inFlags[i] ?? -1], missing = missingFor(p, look?.pills[inLook[i] ?? -1], answer);
    return { number: p.number, missing, ...(speaksAgainst(p, missing, answer) ? { against: true } : {}) };
  });
  return { proofs, pills: pills.map((pill, i) => {
    const { heard: _heard, consensus: _consensus, ...kept } = pill, [first] = proofs[i].missing; void _heard; void _consensus;
    return !first || first === "match" ? kept : { ...kept, result: withoutMatch(kept.result, WHY[first]) };
  }) };
}

type Whole = Asked & { proofs: readonly Proof[]; clumps: readonly BottleClump[]; stray: boolean; unresolved: number; labelDoubt: boolean; against: boolean };
/**
 * "Check one pill" with photos: the same proof, from the one or two photos of that pill. There is no second look at a whole
 * photo here, so its print must be complete (whole-print.ts) and every photo by itself must fit the matched record.
 */
export function proveOnePill(result: CheckResult, views: readonly PillReading[]): CheckResult {
  if (!isPositive(result)) return result;
  const product = result.matchedProduct, raw = product?.imprintRaw;
  const why = !product || !raw ? WHY.record
    : !views.length || !views.every(isWhole) || result.pill.viewConflict ? "We couldn't see this one pill clearly in every photo, so we can't be sure of it."
    : views.some((r) => foreignPrint(r.imprintSides, [raw])) ? WHY.otherPrint
    : views.some((r) => namesAnother(r, product, result.label.drugName)) ? WHY.otherName
    : views.some((r) => colorAgainst(r, product) || shapeAgainst(r, product)) ? WHY.otherLook
    : !shortPrintWhole(raw, result.pill.imprintSides) ? WHY.print : !colorFits(result.pill, product) ? WHY.color : !shapeFits(result.pill, product) ? WHY.shape : null;
  return why ? withoutMatch(result, why) : result;
}

/** Everything the bottle lacks. Only an empty list lets the photo as a whole be called fine. */
export function missingForBottle({ proofs, clumps, stray, unresolved, labelDoubt, against, flags, look }: Whole): BottleMissing[] {
  const lacks: Record<BottleMissing, boolean> = {
    pills: !proofs.length,
    pill: proofs.some((p) => p.missing.length > 0),
    touching: clumps.some((c) => !c.readAsOne),
    unnumbered: stray,
    count: look?.pills.length !== proofs.length || flags?.pills.length !== proofs.length,
    answers: !look || !flags || Boolean(look.lost || flags.lost),
    earlier: unresolved > 0,
    label: labelDoubt,
    against,
  };
  return (Object.keys(lacks) as BottleMissing[]).filter((key) => lacks[key]);
}

const GREEN: ReadonlySet<BottleDecision["verdict"]> = new Set(["MATCH", "LOOKS_RIGHT"]);
const COUNT = { title: "We couldn't count your pills for sure.", instruction: "Two looks at your photo didn't find the same number of pills. Spread them out and snap again." };
const UNPROVEN = { title: "We couldn't check everything in this photo.", instruction: "One of our checks didn't come back complete, so we can't call these pills fine. Spread them out and snap again." };
const AGAINST = { title: "We can't be sure of these pills.", instruction: "One look at this photo saw something that isn't your label's medicine. Show the pills to your pharmacist. New photos of this bottle can't settle it." };
/** A green answer stands only when nothing is missing. */
export function onlyOnProof(decision: BottleDecision, missing: readonly BottleMissing[]): BottleDecision {
  if (!GREEN.has(decision.verdict) || !missing.length) return decision;
  const words = missing.includes("against") ? AGAINST : missing[0] === "count" ? COUNT : UNPROVEN;
  return { ...decision, ...words, verdict: "UNSURE", asks: [], next: "pour_again" };
}

/** A look at another photo of the bottle doesn't fit the pills in this one. */
export const nowAgainst = (decision: BottleDecision): BottleDecision => onlyOnProof(decision, ["against"]);

/** Something in this photo spoke against the label, so no later photo of the bottle can make it fine. */
export const stillHeld = (earlier: EarlierPhoto | null | undefined, against: boolean, pills: number): EarlierPhoto | null =>
  !against ? earlier ?? null : { red: false, question: false, pills, ...earlier, held: true };

export const hears = (): Heard => ({ readings: [], failed: 0 });
/** The same reader, and everything it answers about this pill is kept as proof. */
export const hearing = <A extends unknown[]>(reader: (...args: A) => Promise<PillReading>, heard: Heard) => async (...args: A): Promise<PillReading> => {
  try { const reading = await reader(...args); heard.readings.push(reading); return reading; }
  catch (error) { heard.failed++; throw error; }
};
