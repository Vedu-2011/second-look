// The AI looks at the whole photo, is told the label's medicine, and says which pills don't belong. Here its answer meets
// the FDA record. A flag makes a pill red only when no look at that pill found the label's own print, and the AI's "matches"
// never makes anything fine: every change in this file ends in red or "can't tell".
import type { ImageInput, ReadOptions } from "@/lib/ai/client";
import { DEFAULT_VISION_MODEL } from "@/lib/ai/client";
import type { FlagLabel } from "@/lib/ai/prompts/flag-pills";
import type { AiFlags, AiPhotoReading } from "@/lib/ai/schemas";
import { isNoPrint } from "@/lib/ai/clean-pill";
import { isNoteWord, tokenizeImprint } from "@/lib/match/imprint";
import type { LabelReading, PillReading } from "@/lib/verdict-engine";
import { isConfirmed } from "./decide-bottle";
import { differencesFrom, FLOORS, referenceOf } from "./lookalike";
import { productsIn } from "./look-differs";
import { hasOtherMark, hasStrangeMark } from "./print-proof";
import { pairPhotoReadings, photoImage, placeReadings } from "./photo-look";
import { hasPrint, listed, oneSlipOff, standing } from "./two-readings";
import type { BottlePill } from "./types";

export type FlagReader = (image: ImageInput, options: ReadOptions, label: FlagLabel) => Promise<AiFlags>;
/** What the question counts for against the limits, in single-pill reads: the same as the other whole-photo look. */
export const FLAG_READ_UNITS = 5;
/** The question may never hold up a check: past this it is dropped, and the check goes on without it. */
const FLAG_MS = 60_000;
const NAME_MAX = 160;

/** The label's words, as one short plain line. Null when the label names no medicine: then there is nothing to ask about. */
export function flagLabel({ drugName, strength, ndc }: LabelReading): FlagLabel | null {
  const line = (text: string | null | undefined): string => (text ?? "").replace(/[^\p{L}\p{N} .,/%()+'-]+/gu, " ").replace(/\s+/g, " ").trim();
  const name = line(drugName), amount = line(strength);
  if (!name) return null;
  const squeezed = (text: string): string => text.toLowerCase().replace(/\s/g, "");
  const full = amount && !squeezed(name).includes(squeezed(amount)) ? `${name} ${amount}` : name;
  return { name: full.slice(0, NAME_MAX), ndc: (ndc ?? "").replace(/[^\d-]/g, "").slice(0, 14) };
}

/** Null when the question failed for any reason: the check then goes on exactly as it does without it. */
export async function askForFlags(photo: Buffer, label: FlagLabel, reader: FlagReader, onUsage: ReadOptions["onUsage"]): Promise<AiFlags | null> {
  try { return await reader(await photoImage(photo), { model: DEFAULT_VISION_MODEL, onUsage, maxRetries: 0, deadline: Date.now() + FLAG_MS }, label); }
  catch { return null; }
}

const REASON = {
  red: "The AI compared every pill in the photo with your label and picked this one out as another medicine. We found nothing of your medicine's print on it.",
  record: "The AI picked this pill out as another medicine, but what we read on it is close to your medicine's print, so we can't be sure of it.",
  alike: "The AI picked this pill and others like it out as another medicine. They may just be lying on a side it doesn't know, so we can't be sure of them.",
  print: "The AI's look at the whole photo read a print on this pill that isn't your medicine's, so we can't be sure of it.",
  look: "One look at the whole photo read a print on this pill that isn't your medicine's, so we can't be sure of it.",
  both: "Two looks at the whole photo both read something on this pill that isn't quite your medicine's print, so we can't be sure of it.",
  drawing: "A look at the whole photo saw a drawing or logo on this pill, and the FDA record for your medicine doesn't list one. So we can't be sure of it.",
  unclear: "We couldn't make out the AI's answer about this pill, so we can't be sure of it.",
  softened: "We read a print that isn't your medicine's, but it is close, and a second AI look said this pill belongs. So we can't be sure of it.",
  stands: "In an earlier photo something on this pill didn't fit your medicine. This photo can't settle that, so show it to your pharmacist.",
} as const;

const asReading = (imprintSides: string[]): PillReading => ({ imprintSides, imprintConfidence: 0, colors: [], colorConfidence: 0, shape: "", shapeConfidence: 0, pillVisible: true });
/** Every print any look read on this pill. */
const printsOn = (pill: BottlePill, look: PillReading | null, flagPrint: string): PillReading[] =>
  [pill.result.pill.imprintSides, pill.doubleRead?.firstImprint, pill.doubleRead?.secondImprint, look?.imprintSides, [flagPrint]].map((sides) => asReading(sides ?? [])).filter(hasPrint);
/** On a listed version of the label's medicine, or one slip from it. */
const nearRecord = (print: PillReading, versions: readonly string[]): boolean => standing(print, versions) !== "foreign";
const sharesAPiece = (print: PillReading, versions: readonly string[]): boolean => {
  const read = new Set(tokenizeImprint(print.imprintSides));
  return versions.some((raw) => tokenizeImprint(raw).some((piece) => read.has(piece)));
};
const lookAlike = (a: BottlePill, b: BottlePill): boolean => Boolean(a.features && b.features && !differencesFrom(a.features, referenceOf([b.features]), FLOORS).length);
/** This many flagged pills that look the same are more likely one side of the right pill than so many wrong ones. */
const ALIKE = 3;

/** Without anything that could still read as fine: a match, "looks the same", "face-down" or an earlier match. */
function cleared(pill: BottlePill): BottlePill {
  const { consensus: _c, faceDown: _f, previousVerdict, ...rest } = pill; void _c; void _f;
  return { ...rest, ...(previousVerdict === "MISMATCH" ? { previousVerdict } : {}) };
}
/** `softened` makes it last: no later photo of this pill, or of this bottle, can come out fine. */
const cantTell = (pill: BottlePill, reason: string): BottlePill => ({ ...cleared(pill), openPrint: true, softened: true,
  result: { ...pill.result, verdict: "UNSURE", matchedProduct: null, matchingListings: null, identifiedAs: null, reasons: [reason, ...pill.result.reasons] } });
function red(pill: BottlePill): BottlePill {
  const { carried: _carried, ...now } = cleared(pill); void _carried;
  return { ...now, aiFlag: true, result: { ...pill.result, verdict: "MISMATCH", matchedProduct: null, matchingListings: null, identifiedAs: null, reasons: [REASON.red, ...pill.result.reasons] } };
}

/**
 * Leaves out the words for a drawing: "crescent logo", "score line". Only words that describe go with it. A name, a number
 * or a letter beside it ("TEVA logo", "M logo", "5728 score line") can be stamped on the pill, so that stays.
 */
function withoutDrawings(text: string): string {
  const words = text.split(/\s+/).filter(Boolean), plain = words.map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, "")), drop = new Set<number>();
  plain.forEach((word, i) => {
    if (!["logo", "symbol", "score"].includes(word)) return;
    drop.add(i);
    if (word === "score" && plain[i + 1] === "line") drop.add(i + 1);
    let at = i - 1;
    while (at >= 0 && isNoteWord(plain[at])) drop.add(at--);
  });
  return words.filter((_, i) => !drop.has(i)).join(" ");
}
const printOf = (sides: readonly string[]): PillReading => asReading(sides.map(withoutDrawings).filter((text) => text && !isNoPrint(text)));
const flagPrint = (print: string): PillReading => printOf([print]);
/** Nothing but a drawing was seen ("crescent logo"), and no record here has one. */
const onlyDrawing = (sides: readonly string[], here: readonly string[]): boolean =>
  sides.some((text) => /\b(logo|symbol)\b/i.test(text)) && !printOf(sides).imprintSides.length && !here.some((raw) => /\b(logo|symbol)\b/i.test(raw));
/** A mark none of these prints has: a letter of another alphabet, a half, or 2.5 where they say 25. */
const hasMarkOf = ({ imprintSides }: PillReading, here: readonly string[]): boolean =>
  here.length ? here.every((raw) => hasOtherMark(raw, "", imprintSides)) : hasStrangeMark("", imprintSides);
/** A print, or a mark, that is on none of these versions of the label's medicine. Not even one slip is let go. */
export function foreignPrint(sides: readonly string[], versions: readonly string[]): boolean {
  const print = printOf(sides);
  return hasMarkOf(print, versions) || (hasPrint(print) && !listed(print, versions)) || onlyDrawing(sides, versions);
}
/**
 * What this photo's own pills say the print is: the records we matched, or every listed version when none was. A print another
 * maker uses is no wrong medicine, but beside these pills it is not theirs either.
 */
export function printsHere(pills: readonly BottlePill[], versions: readonly string[]): readonly string[] {
  const matched = pills.some((p) => p.result.matchedProduct) ? productsIn(pills).flatMap((p) => (p.imprintRaw ? [p.imprintRaw] : [])) : [];
  return matched.length ? matched : versions;
}

type Seen = { flags: AiFlags | null; look: AiPhotoReading | null; image: { width: number; height: number } };
/**
 * `earlierRed`: which pills were already red in an earlier photo, by index. `loose`: the AI flagged something that belongs to no numbered pill, so the bottle must not be called fine. A pill that was
 * red in an earlier photo is left alone: nothing in a later photo undoes that. A print the AI wrote down counts whatever it
 * answered beside it. `unchecked`: pills, by index, that one of the two looks at the whole photo doesn't answer for; none of them may be called "the same as the rest".
 */
export function withFlags(pills: readonly BottlePill[], { flags, look, image }: Seen, versions: readonly string[], earlierRed: ReadonlySet<number> = new Set()): { pills: BottlePill[]; loose: boolean; unchecked: Set<number> } {
  const everyPill = new Set(pills.keys());
  // Part of an answer couldn't be read. Nobody knows what it said, so this photo can't be called fine.
  const lost = Boolean(flags?.lost || look?.lost), told = flags?.pills ?? [];
  const boxes = pills.map((p) => p.box), at = placeReadings(flags, boxes, image), looks = pairPhotoReadings(look, boxes, image);
  const said = at.map((i) => (i === null ? null : told[i])), placed = new Set(at);
  const here = printsHere(pills, versions), unchecked = lost || !told.length || !look?.pills.length ? everyPill : new Set([...everyPill].filter((i) => !said[i] || !looks[i]));
  const foreign = (print: PillReading): boolean => hasMarkOf(print, here) || (hasPrint(print) && !listed(print, here));
  const loose = lost || told.some((f, i) => !placed.has(i) && (f.answer === "does_not_match" || foreign(flagPrint(f.print))));
  // Our own clear reading of the label's print outweighs one letter read wrong here, but not another print. And only once in
  // a photo: a print that is one letter off on several pills is what those pills say.
  const slip = (pill: BottlePill, print: PillReading): boolean => hasPrint(print) && !listed(print, here) && isConfirmed(pill) && oneSlipOff(print, here);
  const slips = pills.filter((p, i) => [looks[i]?.imprintSides ?? [], [said[i]?.print ?? ""]].some((sides) => slip(p, printOf(sides)))).length;
  const otherPrint = (pill: BottlePill, print: PillReading): boolean => hasMarkOf(print, here) || (hasPrint(print) && !listed(print, here) && !(slips === 1 && slip(pill, print)));
  const raised = pills.map((p, i) => p.result.verdict !== "MISMATCH" && said[i]?.answer === "does_not_match");
  const held = pills.map((p, i) => raised[i] && printsOn(p, looks[i], said[i]!.print).some((print) => nearRecord(print, versions)));
  return { loose, unchecked, pills: pills.map((pill, i) => {
    if (held[i]) return cantTell(pill, REASON.record);
    if (raised[i]) return pills.filter((other, j) => raised[j] && lookAlike(pill, other)).length >= ALIKE ? cantTell(pill, REASON.alike) : red(pill);
    if (pill.result.verdict !== "MISMATCH") {
      const seen = looks[i] && printOf(looks[i].imprintSides), told = said[i] && flagPrint(said[i].print);
      if (told && otherPrint(pill, told)) return cantTell(pill, REASON.print);
      if (said[i]?.unclear) return cantTell(pill, REASON.unclear);
      // However unsure that look was: one that was read badly may still have seen another medicine. A clean next photo can settle it.
      if (seen && otherPrint(pill, seen)) return { ...cantTell(pill, REASON.look), softened: pill.softened };
      // One look can slip on one letter. Two looks that both see something else on the pill are not a slip.
      if ([seen, told].every((print) => print && hasPrint(print) && !listed(print, here))) return { ...cantTell(pill, REASON.both), softened: pill.softened };
      const drawing = !isConfirmed(pill) && [looks[i]?.imprintSides ?? [], [said[i]?.print ?? ""]].some((sides) => onlyDrawing(sides, here));
      return drawing ? { ...cantTell(pill, REASON.drawing), softened: pill.softened } : pill;
    }
    const print = asReading(pill.result.pill.imprintSides);
    const softer = said[i]?.answer === "matches" && !earlierRed.has(i) && hasPrint(print) && (nearRecord(print, versions) || sharesAPiece(print, versions));
    return softer ? cantTell(pill, REASON.softened) : pill;
  }) };
}

/** A pill held at "can't tell" in an earlier photo: whatever this photo shows on it, it stays "can't tell" or goes red. */
export const stillSoftened = (pills: readonly BottlePill[], before: ReadonlySet<number>): BottlePill[] =>
  pills.map((pill, i) => (!before.has(i) || pill.softened || pill.result.verdict === "MISMATCH" ? pill : cantTell(pill, REASON.stands)));
