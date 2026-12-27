// The only place where a pill or a bottle in a photo is allowed to be called fine. It does not look for a reason to say no: it
// looks for proof, and anything missing, broken or odd means "can't tell" (research/WHY-A-WRONG-GREEN.md). Every other file
// may still take a green away earlier, but none of them can give one that isn't proven here.
import type { AiFlags, AiPhotoReading } from "@/lib/ai/schemas";
import { compareFdaColors, normalizeColor, type ColorWord } from "@/lib/match/color";
import { compareImprint, tokenizeImprint } from "@/lib/match/imprint";
import { compareShapes, normalizeShape, shapeFromCode } from "@/lib/match/shape";
import type { Product } from "@/lib/fda/types";
import { isPositive, withoutMatch } from "@/lib/no-match";
import { COLOR_MIN_CONFIDENCE, SHAPE_MIN_CONFIDENCE, type PillReading } from "@/lib/verdict-engine";
import { foreignPrint } from "./ai-flag";
import { isConfirmed } from "./decide-bottle";
import { placeReadings } from "./photo-look";
import type { BottleClump, BottleDecision, BottlePill, EarlierPhoto, Heard } from "./types";

/** What a pill still lacks before it may be called fine. */
export type Missing =
  | "match" | "record" | "settled" | "closeUp" | "otherPrint" | "print" | "color" | "shape" | "otherLook" | "photo" | "answer";
/** What the bottle still lacks, when every pill in it is proven. */
export type BottleMissing = "pills" | "pill" | "touching" | "unnumbered" | "count" | "answers" | "earlier" | "label" | "against";

type Size = { width: number; height: number };
type Asked = { flags: AiFlags | null; look: AiPhotoReading | null };
export type Proof = { number: number; missing: Missing[] };

const isShare = (n: unknown): boolean => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1;
const isTexts = (list: unknown): list is string[] => Array.isArray(list) && list.every((t) => typeof t === "string");
/** A close-up answer with every field there and in the right form, about one pill that was really seen. */
const isWhole = (r: PillReading): boolean =>
  isTexts(r.imprintSides) && isTexts(r.colors) && typeof r.shape === "string" && [r.imprintConfidence, r.colorConfidence, r.shapeConfidence].every(isShare) && r.pillVisible === true && r.multiplePills === false;

const colorsOf = (r: PillReading): ColorWord[] => r.colors.map(normalizeColor).filter((c): c is ColorWord => Boolean(c));
const colorAgainst = (r: PillReading, product: Product): boolean => r.colorConfidence >= COLOR_MIN_CONFIDENCE && compareFdaColors(product, colorsOf(r)) === "different";
const shapeAgainst = (r: PillReading, product: Product): boolean => r.shapeConfidence >= SHAPE_MIN_CONFIDENCE && compareShapes(shapeFromCode(product.shapeCode), normalizeShape(r.shape)) === "different";
const fits = (result: string): boolean => result !== "different" && result !== "unknown";
const colorFits = (r: PillReading, product: Product): boolean => r.colorConfidence >= COLOR_MIN_CONFIDENCE && fits(compareFdaColors(product, colorsOf(r)));
const shapeFits = (r: PillReading, product: Product): boolean => r.shapeConfidence >= SHAPE_MIN_CONFIDENCE && fits(compareShapes(shapeFromCode(product.shapeCode), normalizeShape(r.shape)));

/** A piece this long with a number in it says which medicine it is. "93" is a whole maker. */
const NAMES_IT = 3;
/** The print read is on this record as it is, and it is all of it or the piece that tells this medicine from the maker's others. */
export function printNamesIt(raw: string, sides: readonly string[]): boolean {
  const { result, partial } = compareImprint(raw, sides, false);
  if (result !== "exact") return false;
  if (!partial) return true;
  const longest = Math.max(...tokenizeImprint(raw).map((t) => t.length));
  return tokenizeImprint([...sides]).some((t) => t.length >= NAMES_IT && t.length === longest && /\d/.test(t));
}

type PhotoEntry = AiPhotoReading["pills"][number];
type Answer = AiFlags["pills"][number];
/** Everything this pill lacks. An empty list is the only thing that lets it be called fine. */
export function missingFor(pill: BottlePill, look: PhotoEntry | undefined, answer: Answer | undefined): Missing[] {
  const { result, heard } = pill, product = result.matchedProduct, raw = product?.imprintRaw;
  if (!isPositive(result) || !isConfirmed(pill)) return ["match"];
  if (!product || !raw) return ["record"];
  const own = [raw], closeUps = heard?.readings ?? [], inPhoto = look ? { ...look, pillVisible: true } as PillReading : null, looks = [...closeUps, ...(inPhoto ? [inPhoto] : [])];
  const lacks: Record<Missing, boolean> = {
    match: false, record: false,
    settled: Boolean(pill.carried || pill.consensus || pill.odd || pill.appearanceWarning || pill.softened || pill.openPrint || pill.aiFlag || pill.fromPile || pill.faceDown || pill.doubleRead?.failed || result.pill.viewConflict),
    closeUp: !closeUps.length || heard?.failed !== 0 || !closeUps.every(isWhole),
    otherPrint: looks.some((r) => foreignPrint(r.imprintSides, own)),
    print: !printNamesIt(raw, result.pill.imprintSides),
    color: !colorFits(result.pill, product),
    shape: !shapeFits(result.pill, product),
    otherLook: looks.some((r) => colorAgainst(r, product) || shapeAgainst(r, product)),
    photo: !inPhoto,
    answer: answer?.answer !== "matches" || Boolean(answer.unclear) || foreignPrint([answer.print], own),
  };
  return (Object.keys(lacks) as Missing[]).filter((key) => lacks[key]);
}

const WHY: Record<Exclude<Missing, "match">, string> = {
  record: "The FDA record for this medicine has no print we can compare with, so we can't be sure of it.",
  settled: "Not everything we saw on this pill agrees, so we can't be sure of it.",
  closeUp: "We couldn't read every close-up of this pill, so we can't be sure of it.",
  otherPrint: "One look at this pill read a print that isn't on your medicine's FDA record, so we can't be sure of it.",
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
  const proofs = pills.map((p, i): Proof => ({ number: p.number, missing: missingFor(p, look?.pills[inLook[i] ?? -1], flags?.pills[inFlags[i] ?? -1]) }));
  return { proofs, pills: pills.map((pill, i) => {
    const { heard: _heard, consensus: _consensus, ...kept } = pill, [first] = proofs[i].missing; void _heard; void _consensus;
    return !first || first === "match" ? kept : { ...kept, result: withoutMatch(kept.result, WHY[first]) };
  }) };
}

type Whole = Asked & { proofs: readonly Proof[]; clumps: readonly BottleClump[]; stray: boolean; unresolved: number; labelDoubt: boolean; against: boolean };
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
const AGAINST = { title: "We can't be sure of these pills.", instruction: "One look at this photo saw something that isn't your label's medicine. Show the pills to your pharmacist, or start a new check." };
/** A green answer stands only when nothing is missing. */
export function onlyOnProof(decision: BottleDecision, missing: readonly BottleMissing[]): BottleDecision {
  if (!GREEN.has(decision.verdict) || !missing.length) return decision;
  const words = missing.includes("against") ? AGAINST : missing[0] === "count" ? COUNT : UNPROVEN;
  return { ...decision, ...words, verdict: "UNSURE", asks: [], next: "pour_again" };
}

/** Something in this photo spoke against the label, so no later photo of the bottle can make it fine. */
export const stillHeld = (earlier: EarlierPhoto | null | undefined, against: boolean, pills: number): EarlierPhoto | null =>
  !against ? earlier ?? null : { red: false, question: false, pills, ...earlier, held: true };

export const hears = (): Heard => ({ readings: [], failed: 0 });
/** The same reader, and everything it answers about this pill is kept as proof. */
export const hearing = <A extends unknown[]>(reader: (...args: A) => Promise<PillReading>, heard: Heard) => async (...args: A): Promise<PillReading> => {
  try { const reading = await reader(...args); heard.readings.push(reading); return reading; }
  catch (error) { heard.failed++; throw error; }
};
