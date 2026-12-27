// One pill, read from its own close-up and again in the whole photo. Code compares the two readings with each other and
// with the FDA prints of the labelled medicine. It decides only how sure we are of the print. The engine still owns the
// verdict: this file never says match or no match.
import { compareColors, normalizeColor } from "@/lib/match/color";
import { compareImprint, recordPieces, tokenizeImprint } from "@/lib/match/imprint";
import { compareShapes, normalizeShape } from "@/lib/match/shape";
import { COLOR_MIN_CONFIDENCE, IMPRINT_MIN_CONFIDENCE, SHAPE_MIN_CONFIDENCE, type PillReading } from "@/lib/verdict-engine";
import { editDistance } from "./double-read";
import type { BottlePill } from "./types";

type Evidence = NonNullable<BottlePill["doubleRead"]>;
export type Settled = { reading: PillReading; evidence: Evidence; note?: string };

/** Just under the engine's bar: an uncertain print can be neither green nor red. */
const UNSURE_AT = 0.69;
/** A reading below this is a guess. It can't argue with another reading. */
const CAN_DISAGREE = 0.5;
/** Half a print proves less, so a poorer look at something else already argues with it. */
const CAN_DISAGREE_WITH_A_SIDE = 0.4;
/** A look below this is a guess, so it can never be half of a match. */
export const MATCH_LOOK = 0.5;
/** Two readings of one print, neither of them sure. How sure they must be together, by what the print would prove. */
const FLOOR = {
  /** The whole print of a listed version. Two looks landing on it by luck is unlikely. */
  whole: { low: MATCH_LOOK, sum: 2 * MATCH_LOOK },
  /** One side of a listed version, or a single character: one look must clear the engine's bar by itself. */
  side: { low: MATCH_LOOK, sum: 1.05, high: IMPRINT_MIN_CONFIDENCE },
  oneCharacter: { low: MATCH_LOOK, sum: 1.1, high: IMPRINT_MIN_CONFIDENCE },
  /** On no version at all. This one leads to red. */
  foreign: { low: 0.4, sum: 1.1 },
  /** One slip away from a listed version (609 for 607). Both looks must be sure, or it may be our mistake. */
  nearMiss: { low: IMPRINT_MIN_CONFIDENCE, sum: 0 },
} as const satisfies Record<string, { low: number; sum: number; high?: number }>;

/** 0.6 + 0.5 must count as 1.1. */
const ROUNDING = 1e-9;
const joined = (sides: readonly string[]): string => tokenizeImprint(sides).join("");
export const hasPrint = (p: PillReading | null | undefined): p is PillReading => Boolean(p && p.pillVisible !== false && !p.multiplePills && joined(p.imprintSides));

/** Long enough that the same characters in the same order are one print, however they were spaced ("L 2 3" and "L23"). */
const SPACING_ONLY = 3;
/** Same characters in any order of sides, with no look-alike folding, and nothing in color or shape against it. */
export function sameReading(a: PillReading, b: PillReading): boolean {
  if (!hasPrint(a) || !hasPrint(b) || a.viewConflict || b.viewConflict) return false;
  const there = compareImprint(a.imprintSides, b.imprintSides, false), back = compareImprint(b.imprintSides, a.imprintSides, false);
  const spacingOnly = joined(a.imprintSides).length >= SPACING_ONLY && joined(a.imprintSides) === joined(b.imprintSides);
  if (!spacingOnly && (there.result !== "exact" || back.result !== "exact" || (there.partial && back.partial))) return false;
  const colors = (p: PillReading) => p.colors.map(normalizeColor).filter((c): c is NonNullable<typeof c> => !!c);
  const colorKnown = Math.min(a.colorConfidence, b.colorConfidence) >= COLOR_MIN_CONFIDENCE, shapeKnown = Math.min(a.shapeConfidence, b.shapeConfidence) >= SHAPE_MIN_CONFIDENCE;
  return !(colorKnown && compareColors(colors(a), colors(b)) === "different") && !(shapeKnown && compareShapes(normalizeShape(a.shape), normalizeShape(b.shape)) === "different");
}

/** Characters that turn into each other when the pill lies upside down, or that a worn stamp mixes up. */
const TURNED: Record<string, string> = { W: "M", "9": "6", "0": "O", D: "O", Q: "O", "1": "I", L: "I", "7": "I", T: "I", "5": "S", "8": "B", "3": "B", "2": "Z", G: "6", U: "C", V: "A", E: "A" };
const turned = (text: string): string => [...text].map((c) => TURNED[c] ?? c).join("");
/** Print worth comparing on its own: every run of neighbouring FDA pieces ("9;3;1174" → 9, 3, 1174, 93, 31174, 931174). */
function pieces(raw: string): string[] {
  const tokens = recordPieces(raw);
  return [...new Set(tokens.flatMap((_, from) => tokens.slice(from).map((_t, n) => tokens.slice(from, from + n + 1).join(""))))];
}
/** The same print with the pill lying the other way up: 869 reads 698. */
const UPSIDE_DOWN: Record<string, string> = { "6": "9", "9": "6", M: "W", W: "M" };
const flipped = (text: string): string => [...text].reverse().map((c) => UPSIDE_DOWN[c] ?? c).join("");
/** Long enough for a part of a word to mean something ("DIL" of PLENDIL, split by the score line). */
const PART_OF_A_WORD = 2;
const oneLetterOff = (a: string, b: string): boolean => turned(a) === turned(b) || editDistance(a, b) <= 1 || (Math.min(a.length, b.length) >= 3 && editDistance(turned(a), turned(b)) <= 1);
/** One plain slip apart, whichever way up the pill lies, or a part of the listed piece. */
const oneSlip = (read: string, piece: string): boolean => oneLetterOff(read, piece) || (read.length === piece.length && oneLetterOff(flipped(read), piece)) || (read.length >= PART_OF_A_WORD && piece.includes(read));

/** The places where `read` differs from pieces of `known`, each piece used once: 0, 1, or 2 for more than one. */
function slips(read: readonly string[], known: readonly string[]): number {
  if (!read.length) return 0;
  const [first, ...rest] = read;
  return Math.min(2, ...known.map((piece, i) => {
    const here = first === piece ? 0 : (first.length === 1 || piece.length === 1 ? turned(first) === turned(piece) : oneSlip(first, piece)) ? 1 : 2;
    return here > 1 ? 2 : here + slips(rest, known.filter((_, k) => k !== i));
  }));
}
/** Pieces longer than this are no print of a pill, and trying every order of them would take too long. */
const MANY_PIECES = 6;
/** One slip away from a listed version, and no more: "93 2283" for "93;2263", but not "83 2283". A piece written twice counts once. */
export function oneSlipOff(reading: PillReading, versions: readonly string[]): boolean {
  const tokens = [...new Set(tokenizeImprint(reading.imprintSides))], whole = joined(reading.imprintSides);
  return versions.some((raw) => {
    const known = recordPieces(raw);
    return (known.length > 1 && whole.length > 1 && pieces(raw).some((piece) => piece.length > 1 && oneSlip(whole, piece))) || (tokens.length <= Math.min(MANY_PIECES, known.length) && known.length <= 2 * MANY_PIECES && slips(tokens, known) <= 1);
  });
}

type Standing = "whole" | "side" | "nearMiss" | "foreign";
/** Where a reading stands against every listed version of the labelled medicine. */
export function standing(reading: PillReading, versions: readonly string[]): Standing {
  const matches = versions.map((raw) => compareImprint(raw, reading.imprintSides, false)).filter((m) => m.result === "exact");
  if (matches.some((m) => !m.partial)) return "whole";
  if (matches.length) return "side";
  const read = [joined(reading.imprintSides)], sides = reading.imprintSides.map((side) => joined([side])).filter(Boolean), tokens = tokenizeImprint(reading.imprintSides);
  // One version has to explain everything that was read. "184" is a slip away from "181", but "MYLAN 184" is not one from "181;O".
  const near = versions.some((raw) => {
    const known = pieces(raw), slip = (text: string): boolean => known.some((piece) => (text.length === 1 || piece.length === 1 ? turned(text) === turned(piece) : oneSlip(text, piece)));
    return [read, sides, tokens].some((texts) => texts.every(slip)) || compareImprint(raw, reading.imprintSides).result !== "none";
  });
  return near ? "nearMiss" : "foreign";
}

const floorFor = (reading: PillReading, versions: readonly string[]): { low: number; sum: number; high?: number } => {
  const kind = standing(reading, versions);
  return kind !== "nearMiss" && joined(reading.imprintSides).length === 1 ? FLOOR.oneCharacter : FLOOR[kind];
};
/** `odd`: the pill also looks unlike the rest. That is evidence of its own, so one foreign letter read twice is enough. */
export function sureTogether(a: PillReading, b: PillReading, versions: readonly string[], odd: boolean): boolean {
  const { low, sum, high = 0 } = floorFor(a, versions), [x, y] = [a.imprintConfidence, b.imprintConfidence];
  return Math.min(x, y) >= low && x + y >= sum - ROUNDING && (Math.max(x, y) >= high || (odd && standing(a, versions) === "foreign"));
}
/** A side with no number on it is often only the maker's name ("Pfizer"), and that is on many medicines. */
const makerOnly = (p: PillReading, versions: readonly string[]): boolean => standing(p, versions) === "side" && !/\d/.test(joined(p.imprintSides));

/** Two readings that differ in a character, yet both say plainly that this is not the label's print. */
function bothForeign(a: PillReading, b: PillReading, versions: readonly string[]): boolean {
  // Two bad looks that differ are not proof: together they must be as sure as two looks that agree on a foreign print.
  if (Math.min(a.imprintConfidence, b.imprintConfidence) < CAN_DISAGREE || a.imprintConfidence + b.imprintConfidence < FLOOR.foreign.sum - ROUNDING || [a, b].some((p) => standing(p, versions) !== "foreign")) return false;
  const [x, y] = [joined(a.imprintSides), joined(b.imprintSides)];
  return Math.min(x.length, y.length) >= 2 && (x.includes(y) || y.includes(x) || editDistance(x, y) * 3 <= Math.max(x.length, y.length));
}

const evidenceOf = (a: PillReading, b: PillReading, agreed: boolean): Evidence => ({ agreed, firstConfidence: a.imprintConfidence, secondConfidence: b.imprintConfidence, firstImprint: a.imprintSides, secondImprint: b.imprintSides });
const agreedOn = (print: PillReading, close: PillReading, a: PillReading, b: PillReading): Settled => ({
  reading: { ...close, imprintSides: print.imprintSides, imprintConfidence: Math.max(IMPRINT_MIN_CONFIDENCE, print === close ? close.imprintConfidence : 0) }, evidence: evidenceOf(a, b, true) });
const uncertain = (close: PillReading, other: PillReading, agreed: boolean, note?: string): Settled => ({
  reading: { ...close, imprintConfidence: Math.min(close.imprintConfidence, UNSURE_AT) }, evidence: evidenceOf(close, other, agreed), ...(note ? { note } : {}) });
/** Both looks saw the same expected piece, and that piece can't confirm the medicine. */
const fragment = (close: PillReading, other: PillReading): Settled => { const settled = uncertain(close, other, true); return { ...settled, evidence: { ...settled.evidence, partial: true } }; };
const BOTH_FOREIGN = "The two readings differ in a character, but neither is on any version of your medicine.";

/** What the close-up and the whole photo say together. Null = they leave it open, so a third reading may help. */
export function settleTwo(close: PillReading, photo: PillReading, versions: readonly string[], odd = false): Settled | null {
  if (!hasPrint(close) || !hasPrint(photo)) return null;
  if (sameReading(close, photo)) {
    if (makerOnly(close, versions)) return close.imprintConfidence >= IMPRINT_MIN_CONFIDENCE ? agreedOn(close, close, close, photo) : fragment(close, photo);
    return sureTogether(close, photo, versions, odd) ? agreedOn(close, close, close, photo) : null;
  }
  if (bothForeign(close, photo, versions)) return { ...agreedOn(close, close, close, photo), evidence: evidenceOf(close, photo, false), note: BOTH_FOREIGN };
  return null;
}

/** How sure another look must be before it argues with this print. */
const arguesFrom = (p: PillReading, versions: readonly string[]): number => (standing(p, versions) === "side" ? CAN_DISAGREE_WITH_A_SIDE : CAN_DISAGREE);
/** The whole print of a listed version was read, not one side of it. */
export const listedWhole = (p: PillReading, versions: readonly string[]): boolean => standing(p, versions) === "whole";
/** What was read fits a listed version, so agreeing on it leads towards green. */
export const listed = (p: PillReading, versions: readonly string[]): boolean => ["whole", "side"].includes(standing(p, versions));
/** `more` holds every piece of `less`, so nothing in `less` argues with it. */
const holds = (more: PillReading, less: PillReading): boolean => compareImprint(more.imprintSides, less.imprintSides, false).result === "exact";
/**
 * The reading left out speaks against the pair that agrees. Towards red it must itself be sure. Towards green much less is
 * enough: a print the pair doesn't have, read about as well as the weaker of the two, keeps the pill at "can't tell".
 */
function speaksAgainst(out: PillReading, a: PillReading, b: PillReading, versions: readonly string[]): boolean {
  if (!hasPrint(out) || sameReading(a, out)) return false;
  if (!listed(a, versions)) return out.imprintConfidence >= IMPRINT_MIN_CONFIDENCE;
  if (holds(a, out) || (holds(out, a) && listed(out, versions))) return false;
  return out.imprintConfidence >= Math.min(arguesFrom(a, versions), a.imprintConfidence, b.imprintConfidence);
}

/** With a third, independent reading: two that agree win, unless the one left out speaks against them. */
export function settleThree(close: PillReading, photo: PillReading, third: PillReading, versions: readonly string[], odd = false): Settled {
  const all = [{ a: close, b: photo, out: third }, { a: close, b: third, out: photo }, { a: photo, b: third, out: close }];
  const pair = all.find(({ a, b, out }) => sameReading(a, b) && !makerOnly(a, versions) && sureTogether(a, b, versions, odd) && !speaksAgainst(out, a, b, versions));
  if (pair) return agreedOn(pair.a, close, pair.a, pair.b);
  const foreign = hasPrint(third) && [photo, close].find((p) => hasPrint(p) && bothForeign(p, third, versions));
  // A red from readings that differ needs all three to be off the label, or nothing readable in the one left out.
  if (foreign && all.every(({ out }) => !hasPrint(out) || standing(out, versions) === "foreign")) return { ...agreedOn(foreign, close, foreign, third), evidence: evidenceOf(foreign, third, false), note: BOTH_FOREIGN };
  if (sameReading(close, third) && makerOnly(close, versions)) return fragment(close, third);
  return uncertain(close, third, false);
}

/**
 * The photo reading speaks clearly against the close-up, so the close-up can't settle it alone. Seeing less of the same print
 * is no argument ("TAP" beside "TAP, PREVACID 30"). Seeing MORE is one, unless all of it is on one listed version.
 */
export const disagrees = (close: PillReading, photo: PillReading | null, versions: readonly string[]): boolean =>
  hasPrint(close) && hasPrint(photo) && photo.imprintConfidence >= arguesFrom(close, versions) && !sameReading(close, photo) &&
  !holds(close, photo) && !(holds(photo, close) && listed(photo, versions)) &&
  !(standing(close, versions) === "foreign" && standing(photo, versions) === "foreign");

/** A print one slip from a listed version and on none of them: red on one look alone would often be our own misreading. */
export const needsSecondLook = (p: PillReading, versions: readonly string[]): boolean =>
  hasPrint(p) && standing(p, versions) === "nearMiss" && versions.every((raw) => compareImprint(raw, p.imprintSides).result === "none");

/** `failed`: one more look was asked for and never came back, so nothing else may stand in for it. */
export const withUncertainPrint = (close: PillReading, photo: PillReading, failed = false): Settled => {
  const settled = uncertain(close, photo, sameReading(close, photo));
  return failed ? { ...settled, evidence: { ...settled.evidence, agreed: false, failed: true } } : settled;
};
export const printKey = (p: PillReading): string => tokenizeImprint(p.imprintSides).sort().join("|");
