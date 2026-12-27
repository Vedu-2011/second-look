// What one photo of "Check one pill" says about the label, all by itself. The first side, the other side and the photo of a
// try whose answer never arrived are all judged by this one rule.
import type { CheckResult } from "./check-service";
import { resolveLabelData, runCheck } from "./check-service";
import { speaksAgainstAll } from "./bottle/green-gate";
import { foldConfusables, recordPieces, tokenizeImprint } from "./match/imprint";
import type { LabelReading, PillReading } from "./verdict-engine";
import { IMPRINT_MIN_CONFIDENCE } from "./verdict-engine";

/** `red`: a print that isn't the label's. "doubt": something no other photo may hide. "later": this label names nothing to
 * hold the print against, so the next label has to. null: nothing against the pill. */
export type Judged = { red: CheckResult } | "doubt" | "later" | null;
export type Judge = (pill: PillReading) => Promise<Judged>;

/** "(x2)" is the reader counting pills, not a print. */
const TIMES = /[([]?\s*(?:\b[x×]\s*\d(?!\d)|\b\d\s*[x×](?![a-z0-9]))\s*[)\]]?/gi;
/** "G12G12" is "G12" on two pills. A single character twice ("11") can be a print of its own. */
const unrepeat = (token: string): string => /^(.{2,}?)\1+$/.exec(token)?.[1] ?? token;
/** The word is made of whole pieces of the record, each as often as it likes. */
const madeOf = (word: string, pieces: readonly string[]): boolean => !word || pieces.some((piece) => piece && word.startsWith(piece) && madeOf(word.slice(piece.length), pieces));
/** A part of one piece, or one that lies upside down: "1" or "ZI" beside a whole "12". "13" is neither. */
function partOf(word: string, pieces: readonly string[]): boolean {
  const seen = foldConfusables(word);
  return pieces.map(foldConfusables).some((piece) => piece.includes(seen) || [...piece].reverse().join("").includes(seen));
}

/** With more than one pill in the photo, or none that was clearly seen, all letters come as one reading. */
async function judgeTogether(label: LabelReading, pill: PillReading): Promise<Judged> {
  if (!tokenizeImprint(pill.imprintSides).length) return null;
  const one = { ...pill, imprintSides: pill.imprintSides.map((side) => side.replace(TIMES, " ")), pillVisible: true, multiplePills: false, imprintConfidence: 1 };
  const read = tokenizeImprint(one.imprintSides);
  if (!read.length) return "doubt";
  const result = await runCheck(label, one);
  if (!result.expected) return "later";
  if (result.verdict !== "MISMATCH") return null;
  if ((await runCheck(label, { ...one, imprintSides: [...new Set(read.map(unrepeat))] })).verdict !== "MISMATCH") return null;
  const pieces = recordPieces(result.expected?.imprintRaw), all = read.join(" ");
  if (pieces.length && pieces.every((piece) => all.includes(piece))) {
    const over = read.filter((word) => !madeOf(word, pieces));
    if (over.every((word) => partOf(word, pieces))) return over.length ? "doubt" : null;
  }
  // Letters without a pill may be the label's own, and faint ones may be misread.
  return pill.pillVisible === false || pill.imprintConfidence < IMPRINT_MIN_CONFIDENCE ? "doubt" : { red: result };
}

/** The photo names another medicine, or shows a color or shape that no version of the label's medicine has, or says something we can't
 * take in. The same rule as for every look at a poured pill. Without a print it is still something no other photo may hide. */
async function looksWrong(label: LabelReading, pill: PillReading): Promise<boolean> {
  const { data } = await resolveLabelData(label), versions = [...(data.labelProduct ? [data.labelProduct] : []), ...(data.sameDrugProducts ?? [])];
  // Of a photo without one clear pill only the named medicine is about a pill; its colors may be the table's or another pill's.
  const one = pill.pillVisible === false || pill.multiplePills ? { ...pill, colors: [], shape: "" } : pill;
  return speaksAgainstAll(one, versions, label.drugName);
}

export async function judgeOnePhoto(label: LabelReading, pill: PillReading): Promise<Judged> {
  const judged = await judgePrint(label, pill);
  return judged === null && (await looksWrong(label, pill)) ? "doubt" : judged;
}

async function judgePrint(label: LabelReading, pill: PillReading): Promise<Judged> {
  if (!tokenizeImprint(pill.imprintSides).length) return null;
  if (pill.multiplePills || pill.pillVisible === false) return judgeTogether(label, pill);
  const result = await runCheck(label, pill);
  if (!result.expected) return "later";
  if (result.verdict === "MISMATCH") return { red: result };
  // Half a print, or a faint one that may be the label's, is what the other side is asked for. A faint print that would be a red
  // if it were clear is a doubt, and so is a clear one on a pill that looks different.
  if (pill.imprintConfidence < IMPRINT_MIN_CONFIDENCE) return (await runCheck(label, { ...pill, imprintConfidence: 1 })).verdict === "MISMATCH" ? "doubt" : null;
  return result.features.some((row) => row.result === "mismatch") ? "doubt" : null;
}
